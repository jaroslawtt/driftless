import {
  DocumentAccess,
  DocumentCommentErrorCode,
  DocumentCommentLimit,
  DocumentCommentStatus,
  type DocumentCommentEditRequestDto,
  type DocumentCommentListQueryDto,
  type DocumentCommentListResponseDto,
  type DocumentCommentReplyRequestDto,
  type DocumentCommentThreadCreateRequestDto,
  type DocumentCommentThreadDetailDto,
} from "@shared/index";
import { DocumentCommentThreadEntity } from "./document-comment.entity";
import { type DocumentCommentRepository } from "./document-comment.repository";
import { DocumentCommentError } from "./libs/exceptions/exceptions";
import { decodeAnchorPosition } from "./libs/helpers/helpers";
import {
  type DocumentCommentWrite,
  type IDocumentCommentListener,
  type IDocumentCommentWriteListener,
} from "./libs/interfaces/interfaces";
import {
  type CommentAccess,
  type CommentWithAuthor,
  type ThreadWithPeople,
} from "./libs/types/types";
import { notifyDetached, toSafeLogEntry } from "~/libs/helpers/helpers";
import { TokenBucket } from "~/libs/packages/token-bucket/token-bucket";

type Actor = { documentId: string; userId: string };
type Constructor = {
  now?: () => number;
  repository: DocumentCommentRepository;
};
type Written = {
  // Null when the call deleted the thread.
  detail: DocumentCommentThreadDetailDto | null;
  // False for the repeat of a request that was already applied.
  created: boolean;
  // The thread's change to announce, when this call wrote anything.
  change: { deleted: boolean; version: number } | null;
  // The comment this call wrote or edited, for the write listener; null for
  // a repeat and for the writes that touch no comment text.
  comment: Pick<DocumentCommentWrite, "commentId" | "kind"> | null;
};

const requireDetail = (written: Written): DocumentCommentThreadDetailDto => {
  if (written.detail === null) throw new Error("Thread detail is missing");

  return written.detail;
};

// A bucket full again after a minute is the same as none: idle ones go.
const BUCKET_IDLE_MS = 60_000;
// The seconds until one more write is allowed at the refill rate below.
const RETRY_AFTER_SECONDS = Math.ceil(
  60 / DocumentCommentLimit.WRITES_PER_MINUTE,
);

// No-op until the collaboration barrel hands over its room registry.
const NO_LISTENER: IDocumentCommentListener = {
  onCommentThreadChanged: () => {},
};
const NO_WRITE_LISTENER: IDocumentCommentWriteListener = {
  onCommentWritten: () => {},
};

class DocumentCommentService {
  public static readonly retryAfterSeconds = RETRY_AFTER_SECONDS;

  private readonly buckets = new Map<
    string,
    { bucket: TokenBucket; usedAt: number }
  >();

  private listener: IDocumentCommentListener = NO_LISTENER;

  private readonly now: () => number;

  private readonly repository: DocumentCommentRepository;

  private sweptAt: number;

  private writeListener: IDocumentCommentWriteListener = NO_WRITE_LISTENER;

  public constructor({ now = Date.now, repository }: Constructor) {
    this.now = now;
    this.repository = repository;
    this.sweptAt = now();
  }

  // Called once, by the collaboration barrel (ADR-0019, decision 3).
  public setChangeListener(listener: IDocumentCommentListener): void {
    this.listener = listener;
  }

  // Called once, by the notifications barrel (ADR-0021, decision 3.3): a
  // written comment is told after the commit, never awaited. The room
  // registry keeps `setChangeListener`.
  public setWriteListener(listener: IDocumentCommentWriteListener): void {
    this.writeListener = listener;
  }

  public async list({
    documentId,
    query,
    userId,
  }: Actor & {
    query: DocumentCommentListQueryDto;
  }): Promise<DocumentCommentListResponseDto> {
    return await this.repository.withAccess(
      { documentId, userId },
      async (access, repository) => {
        const isOpen = query.status === DocumentCommentStatus.OPEN;
        const rows = isOpen
          ? await repository.listOpen(documentId)
          : await repository.listResolved({
              before: query.before,
              documentId,
              limit: query.pageSize,
            });
        const page = isOpen ? rows : rows.slice(0, query.pageSize);
        const summaries = await repository.summarize(
          page.map(({ thread }) => thread.id),
        );
        const last = page.at(-1);

        return {
          generation: access.generation,
          threads: page.flatMap((thread) => {
            const summary = summaries.get(thread.thread.id);

            return summary === undefined
              ? []
              : [
                  DocumentCommentThreadEntity.initialize({
                    thread,
                    commentCount: summary.count,
                    firstComment: summary.first,
                  }).toSummary(),
                ];
          }),
          nextCursor:
            !isOpen && rows.length > query.pageSize && last !== undefined
              ? last.cursor
              : null,
        };
      },
    );
  }

  public async find({
    documentId,
    threadId,
    userId,
  }: Actor & { threadId: string }): Promise<DocumentCommentThreadDetailDto> {
    return await this.repository.withAccess(
      { documentId, userId },
      async (_access, repository) => {
        const thread = await repository.findThread({ documentId, threadId });

        if (thread === null) throw new DocumentCommentError("thread-not-found");

        return await this.detail(thread, repository);
      },
    );
  }

  public async createThread({
    documentId,
    payload,
    userId,
  }: Actor & {
    payload: DocumentCommentThreadCreateRequestDto;
  }): Promise<{ created: boolean; detail: DocumentCommentThreadDetailDto }> {
    this.takeWriteToken(userId);

    const start = decodeAnchorPosition(payload.anchor.start);
    const end = decodeAnchorPosition(payload.anchor.end);
    const written = await this.repository.withAccess(
      { documentId, userId },
      async (access, repository): Promise<Written> => {
        // Every limit check and insert of the document, one at a time.
        await repository.lockDocumentComments(documentId);

        const repeat = await repository.findThreadByRequest({
          authorId: userId,
          documentId,
          requestId: payload.requestId,
        });

        if (repeat !== null) {
          const detail = await this.detail(repeat, repository);
          const sameAnchor =
            Buffer.compare(repeat.thread.anchorStart, start) === 0 &&
            Buffer.compare(repeat.thread.anchorEnd, end) === 0;

          if (
            !sameAnchor ||
            repeat.thread.generation !== payload.generation ||
            repeat.thread.quote !== payload.quote ||
            detail.firstComment.body !== payload.body
          ) {
            throw new DocumentCommentError(
              DocumentCommentErrorCode.OPERATION_CONFLICT,
            );
          }

          return { detail, created: false, change: null, comment: null };
        }

        if (payload.generation !== access.generation) {
          throw new DocumentCommentError(
            DocumentCommentErrorCode.GENERATION_CHANGED,
          );
        }

        const counts = await repository.countThreads(documentId);

        if (counts.total >= DocumentCommentLimit.THREADS_MAX) {
          throw new DocumentCommentError(DocumentCommentErrorCode.TOTAL_LIMIT);
        }

        if (counts.open >= DocumentCommentLimit.OPEN_THREADS_MAX) {
          throw new DocumentCommentError(DocumentCommentErrorCode.THREAD_LIMIT);
        }

        const threadId = await repository.insertThread({
          anchorEnd: end,
          anchorStart: start,
          authorId: userId,
          documentId,
          generation: payload.generation,
          quote: payload.quote,
          requestId: payload.requestId,
        });

        const commentId = await repository.insertComment({
          authorId: userId,
          body: payload.body,
          requestId: payload.requestId,
          threadId,
        });

        const thread = await repository.findThread({ documentId, threadId });

        if (thread === null) throw new Error("Created thread is missing");

        return {
          detail: await this.detail(thread, repository),
          created: true,
          change: { deleted: false, version: thread.thread.version },
          comment: { commentId, kind: "thread" },
        };
      },
    );

    this.notifyWritten({
      authorId: userId,
      documentId,
      threadId: requireDetail(written).id,
      written,
    });
    await this.announce({
      documentId,
      threadId: requireDetail(written).id,
      written,
    });

    return { created: written.created, detail: requireDetail(written) };
  }

  public async reply({
    documentId,
    payload,
    threadId,
    userId,
  }: Actor & {
    payload: DocumentCommentReplyRequestDto;
    threadId: string;
  }): Promise<{ created: boolean; detail: DocumentCommentThreadDetailDto }> {
    this.takeWriteToken(userId);

    const written = await this.writeThread(
      { documentId, threadId, userId },
      async ({ repository, thread }) => {
        const repeat = await repository.findCommentByRequest({
          authorId: userId,
          requestId: payload.requestId,
          threadId,
        });

        if (repeat !== null) {
          if (repeat.body !== payload.body) {
            throw new DocumentCommentError(
              DocumentCommentErrorCode.OPERATION_CONFLICT,
            );
          }

          return { created: false, change: null, comment: null, thread };
        }

        if (thread.thread.status === DocumentCommentStatus.RESOLVED) {
          throw new DocumentCommentError(
            DocumentCommentErrorCode.THREAD_RESOLVED,
          );
        }

        if (
          (await repository.countComments(threadId)) >=
          DocumentCommentLimit.COMMENTS_PER_THREAD_MAX
        ) {
          throw new DocumentCommentError(
            DocumentCommentErrorCode.COMMENT_LIMIT,
          );
        }

        const commentId = await repository.insertComment({
          authorId: userId,
          body: payload.body,
          requestId: payload.requestId,
          threadId,
        });

        return {
          created: true,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId),
          },
          comment: { commentId, kind: "reply" },
          thread,
        };
      },
    );

    this.notifyWritten({ authorId: userId, documentId, threadId, written });
    await this.announce({ documentId, threadId, written });

    return { created: written.created, detail: requireDetail(written) };
  }

  public async edit({
    commentId,
    documentId,
    payload,
    threadId,
    userId,
  }: Actor & {
    commentId: string;
    payload: DocumentCommentEditRequestDto;
    threadId: string;
  }): Promise<DocumentCommentThreadDetailDto> {
    this.takeWriteToken(userId);

    const written = await this.writeThread(
      { documentId, threadId, userId },
      async ({ repository, thread }) => {
        const comment = await repository.findComment({ commentId, threadId });

        if (comment === null)
          throw new DocumentCommentError("comment-not-found");

        // Only the author edits, the owner included.
        if (comment.authorId !== userId) {
          throw new DocumentCommentError("forbidden");
        }

        await repository.updateCommentBody({ body: payload.body, commentId });

        return {
          created: false,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId),
          },
          comment: { commentId, kind: "edit" },
          thread,
        };
      },
    );

    this.notifyWritten({ authorId: userId, documentId, threadId, written });
    await this.announce({ documentId, threadId, written });

    return requireDetail(written);
  }

  public async deleteComment({
    commentId,
    documentId,
    threadId,
    userId,
  }: Actor & { commentId: string; threadId: string }): Promise<void> {
    this.takeWriteToken(userId);

    const written = await this.writeThread(
      { documentId, threadId, userId },
      async ({ access, repository, thread }) => {
        const comments = await repository.findComments(threadId);
        const comment = comments.find(
          ({ comment: row }) => row.id === commentId,
        );

        if (comment === undefined) {
          throw new DocumentCommentError("comment-not-found");
        }

        const isOwner = access.access === DocumentAccess.OWNER;

        if (comments[0]?.comment.id === commentId) {
          // The first comment is the thread: the owner, or its author while
          // nobody else replied (ADR-0019, decision 5).
          const isOwnThread =
            thread.thread.authorId === userId &&
            (await repository.countCommentsOfOthers({ threadId, userId })) ===
              0;

          if (!isOwner && !isOwnThread) {
            throw new DocumentCommentError("forbidden");
          }

          const version = thread.thread.version + 1;

          await repository.deleteThread(threadId);

          return { created: false, change: { deleted: true, version }, thread };
        }

        if (!isOwner && comment.comment.authorId !== userId) {
          throw new DocumentCommentError("forbidden");
        }

        await repository.deleteComment(commentId);

        return {
          created: false,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId),
          },
          thread,
        };
      },
    );

    await this.announce({ documentId, threadId, written });
  }

  public async resolve(
    actor: Actor & { threadId: string },
  ): Promise<DocumentCommentThreadDetailDto> {
    return await this.changeStatus(actor, DocumentCommentStatus.RESOLVED);
  }

  public async reopen(
    actor: Actor & { threadId: string },
  ): Promise<DocumentCommentThreadDetailDto> {
    return await this.changeStatus(actor, DocumentCommentStatus.OPEN);
  }

  private async changeStatus(
    { documentId, threadId, userId }: Actor & { threadId: string },
    status: "open" | "resolved",
  ): Promise<DocumentCommentThreadDetailDto> {
    this.takeWriteToken(userId);

    const isReopen = status === DocumentCommentStatus.OPEN;
    const written = await this.writeThread(
      { documentId, threadId, userId, lockDocument: isReopen },
      async ({ access, repository, thread }) => {
        // Owner, any editor and the thread's author (decision 5).
        if (
          access.access === DocumentAccess.VIEWER &&
          thread.thread.authorId !== userId
        ) {
          throw new DocumentCommentError("forbidden");
        }

        // Already there: the current thread, nothing written, same version.
        if (thread.thread.status === status) {
          return { created: false, change: null, thread };
        }

        if (
          isReopen &&
          (await repository.countThreads(documentId)).open >=
            DocumentCommentLimit.OPEN_THREADS_MAX
        ) {
          throw new DocumentCommentError(DocumentCommentErrorCode.THREAD_LIMIT);
        }

        return {
          created: false,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId, {
              status,
              resolvedAt: isReopen ? null : new Date(),
              resolvedBy: isReopen ? null : userId,
            }),
          },
          thread,
        };
      },
    );

    await this.announce({ documentId, threadId, written });

    return requireDetail(written);
  }

  // The access check, the locks (document before thread, ADR-0019 decision
  // 8) and the thread read again after the change, all in one transaction.
  private async writeThread(
    {
      documentId,
      lockDocument = false,
      threadId,
      userId,
    }: Actor & { lockDocument?: boolean; threadId: string },
    operation: (context: {
      access: CommentAccess;
      repository: DocumentCommentRepository;
      thread: ThreadWithPeople;
    }) => Promise<
      Pick<Written, "change" | "created"> & {
        comment?: Written["comment"];
        thread: ThreadWithPeople;
      }
    >,
  ): Promise<Written> {
    return await this.repository.withAccess(
      { documentId, userId },
      async (access, repository) => {
        if (lockDocument) await repository.lockDocumentComments(documentId);

        const thread = await repository.findThread(
          { documentId, threadId },
          { lock: true },
        );

        if (thread === null) throw new DocumentCommentError("thread-not-found");

        const result = await operation({ access, repository, thread });
        const current = await repository.findThread({ documentId, threadId });

        if (current === null && result.change?.deleted !== true) {
          throw new Error("Changed thread is missing");
        }

        return {
          detail: result.change?.deleted
            ? null
            : await this.detail(current ?? thread, repository),
          created: result.created,
          change: result.change,
          comment: result.comment ?? null,
        };
      },
    );
  }

  private async detail(
    thread: ThreadWithPeople,
    repository: DocumentCommentRepository,
  ): Promise<DocumentCommentThreadDetailDto> {
    const comments: CommentWithAuthor[] = await repository.findComments(
      thread.thread.id,
    );
    const [first] = comments;

    if (first === undefined) throw new Error("Thread without comments");

    return DocumentCommentThreadEntity.initialize({
      thread,
      commentCount: comments.length,
      firstComment: first,
      comments,
    }).toDetail();
  }

  // After the commit, not awaited (ADR-0021, decision 2): the answer neither
  // waits for the notifications nor changes with them.
  private notifyWritten({
    authorId,
    documentId,
    threadId,
    written,
  }: {
    authorId: string;
    documentId: string;
    threadId: string;
    written: Written;
  }): void {
    if (written.comment === null) return;

    const { commentId, kind } = written.comment;

    notifyDetached("Telling a comment write failed", () =>
      this.writeListener.onCommentWritten({
        addedMentionIds: [],
        authorId,
        commentId,
        documentId,
        kind,
        threadId,
      }),
    );
  }

  // After the commit: a failing listener never changes the answer.
  private async announce({
    documentId,
    threadId,
    written,
  }: {
    documentId: string;
    threadId: string;
    written: Written;
  }): Promise<void> {
    if (written.change === null) return;

    try {
      await this.listener.onCommentThreadChanged({
        documentId,
        threadId,
        version: written.change.version,
        deleted: written.change.deleted,
      });
    } catch (error: unknown) {
      console.error(
        "Announcing a comment thread change failed",
        toSafeLogEntry(error),
      );
    }
  }

  // 30 writes a minute per user, in this process (ADR-0019, decision 7).
  private takeWriteToken(userId: string): void {
    const now = this.now();

    if (now - this.sweptAt >= BUCKET_IDLE_MS) {
      for (const [id, { usedAt }] of this.buckets) {
        if (now - usedAt >= BUCKET_IDLE_MS) this.buckets.delete(id);
      }

      this.sweptAt = now;
    }

    const entry = this.buckets.get(userId) ?? {
      bucket: new TokenBucket({
        capacity: DocumentCommentLimit.WRITES_PER_MINUTE,
        now: this.now,
        rate: DocumentCommentLimit.WRITES_PER_MINUTE / 60,
      }),
      usedAt: now,
    };

    entry.usedAt = now;
    this.buckets.set(userId, entry);

    if (!entry.bucket.take(1)) throw new DocumentCommentError("rate-limited");
  }
}

export { DocumentCommentService };
