import {
  DocumentAccess,
  DocumentCommentErrorCode,
  DocumentCommentLimit,
  DocumentCommentStatus,
  DocumentCommentUnprocessableCode,
  NotificationLimit,
  type DocumentCommentEditRequestDto,
  type DocumentCommentListQueryDto,
  type DocumentCommentListResponseDto,
  type DocumentCommentReplyRequestDto,
  type DocumentCommentThreadCreateRequestDto,
  type DocumentCommentThreadDetailDto,
  type DocumentMentionableResponseDto,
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
  comment: Pick<
    DocumentCommentWrite,
    "addedMentionIds" | "commentId" | "kind"
  > | null;
};

type Mentions = DocumentCommentThreadCreateRequestDto["mentions"];

const requireDetail = (written: Written): DocumentCommentThreadDetailDto => {
  if (written.detail === null) throw new Error("Thread detail is missing");

  return written.detail;
};

// A bucket full again after a minute is the same as none: idle ones go.
const BUCKET_IDLE_MS = 60_000;
// The seconds until one more request is allowed at the refill rate.
const retryAfter = (perMinute: number): number => Math.ceil(60 / perMinute);
const RETRY_AFTER_SECONDS = retryAfter(DocumentCommentLimit.WRITES_PER_MINUTE);
const MENTIONABLE_RETRY_AFTER_SECONDS = retryAfter(
  NotificationLimit.MENTIONABLE_PER_MINUTE,
);

type Buckets = Map<string, { bucket: TokenBucket; usedAt: number }>;

// No-op until the collaboration barrel hands over its room registry.
const NO_LISTENER: IDocumentCommentListener = {
  onCommentThreadChanged: () => {},
};
const NO_WRITE_LISTENER: IDocumentCommentWriteListener = {
  onCommentWritten: () => {},
};

class DocumentCommentService {
  // Comment writes, and `mentionable` reads (ADR-0021, decision 9): the
  // limiter of that route belongs to this package.
  private readonly buckets: Buckets = new Map();

  private readonly mentionableBuckets: Buckets = new Map();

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

  // The people the caller may mention: the owner and the members, not the
  // caller (ADR-0021, decision 5). Open to every role; the limiter comes
  // before the access check (decision 8's order of refusals).
  public async mentionable({
    documentId,
    q,
    userId,
  }: Actor & { q: string }): Promise<DocumentMentionableResponseDto> {
    this.takeMentionableToken(userId);

    return await this.repository.withAccess(
      { documentId, userId },
      async (access, repository) => ({
        items: await repository.findMentionable({
          documentId,
          ownerId: access.ownerId,
          q,
          userId,
        }),
      }),
    );
  }

  public async createThread({
    documentId,
    payload,
    userId,
  }: Actor & {
    payload: DocumentCommentThreadCreateRequestDto;
  }): Promise<{ created: boolean; detail: DocumentCommentThreadDetailDto }> {
    this.peekWriteToken(userId);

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

        // Spent after the access check and the repeat lookup: a 404 or a
        // repeat of the same request costs nothing.
        this.takeWriteToken(userId);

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

        await this.checkMentions({
          access,
          mentions: payload.mentions,
          repository,
        });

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
        const addedMentionIds = await repository.replaceMentions({
          commentId,
          next: payload.mentions ?? [],
        });

        const thread = await repository.findThread({ documentId, threadId });

        if (thread === null) throw new Error("Created thread is missing");

        return {
          detail: await this.detail(thread, repository),
          created: true,
          change: { deleted: false, version: thread.thread.version },
          comment: { addedMentionIds, commentId, kind: "thread" },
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
    this.peekWriteToken(userId);

    const written = await this.writeThread(
      { documentId, threadId, userId },
      async ({ access, repository, thread }) => {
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

        this.takeWriteToken(userId);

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

        await this.checkMentions({
          access,
          mentions: payload.mentions,
          repository,
        });

        const commentId = await repository.insertComment({
          authorId: userId,
          body: payload.body,
          requestId: payload.requestId,
          threadId,
        });
        const addedMentionIds = await repository.replaceMentions({
          commentId,
          next: payload.mentions ?? [],
        });

        return {
          created: true,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId),
          },
          comment: { addedMentionIds, commentId, kind: "reply" },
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
    this.peekWriteToken(userId);

    const written = await this.writeThread(
      { documentId, threadId, userId },
      async ({ access, repository, thread }) => {
        const comment = await repository.findComment({ commentId, threadId });

        if (comment === null)
          throw new DocumentCommentError("comment-not-found");

        // Only the author edits, the owner included.
        if (comment.authorId !== userId) {
          throw new DocumentCommentError("forbidden");
        }

        this.takeWriteToken(userId);
        await this.checkMentions({
          access,
          mentions: payload.mentions,
          repository,
        });
        await repository.updateCommentBody({ body: payload.body, commentId });

        // The mentions are replaced whole; only the people new to the
        // comment are told (ADR-0021, decision 4).
        const addedMentionIds = await repository.replaceMentions({
          commentId,
          next: payload.mentions ?? [],
        });

        return {
          created: false,
          change: {
            deleted: false,
            version: await repository.touchThread(threadId),
          },
          comment: { addedMentionIds, commentId, kind: "edit" },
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
    this.peekWriteToken(userId);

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

        this.takeWriteToken(userId);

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
    this.peekWriteToken(userId);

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

        this.takeWriteToken(userId);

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

    const { addedMentionIds, commentId, kind } = written.comment;

    notifyDetached("Telling a comment write failed", () =>
      this.writeListener.onCommentWritten({
        addedMentionIds,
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

  // Every mentioned user must read the document now, else 422 with no word
  // on who exists (ADR-0021, decision 5). Inside the write's transaction and
  // without locking the document row, as the access check is.
  private async checkMentions({
    access,
    mentions,
    repository,
  }: {
    access: CommentAccess;
    mentions: Mentions;
    repository: DocumentCommentRepository;
  }): Promise<void> {
    const userIds = [...new Set((mentions ?? []).map(({ userId }) => userId))];
    const readable = await repository.findReadableUserIds({
      documentId: access.documentId,
      ownerId: access.ownerId,
      userIds,
    });

    if (userIds.some((userId) => !readable.has(userId))) {
      throw new DocumentCommentError(
        DocumentCommentUnprocessableCode.INVALID_MENTION,
      );
    }
  }

  // 30 writes a minute per user, in this process (ADR-0019, decision 7). The
  // request only peeks first (an empty bucket is a 429 with no database); the
  // token is spent inside the write, after access and the repeat check.
  private peekWriteToken(userId: string): void {
    const entry = this.buckets.get(userId);

    if (entry !== undefined && !entry.bucket.peek(1)) {
      throw new DocumentCommentError("rate-limited", RETRY_AFTER_SECONDS);
    }
  }

  private takeWriteToken(userId: string): void {
    if (
      !this.takeToken(
        this.buckets,
        userId,
        DocumentCommentLimit.WRITES_PER_MINUTE,
      )
    ) {
      throw new DocumentCommentError("rate-limited", RETRY_AFTER_SECONDS);
    }
  }

  // 120 `mentionable` requests a minute per user, in this process (ADR-0021,
  // decision 9).
  private takeMentionableToken(userId: string): void {
    if (
      !this.takeToken(
        this.mentionableBuckets,
        userId,
        NotificationLimit.MENTIONABLE_PER_MINUTE,
      )
    ) {
      throw new DocumentCommentError(
        "rate-limited",
        MENTIONABLE_RETRY_AFTER_SECONDS,
      );
    }
  }

  private takeToken(
    buckets: Buckets,
    userId: string,
    perMinute: number,
  ): boolean {
    const now = this.now();

    if (now - this.sweptAt >= BUCKET_IDLE_MS) {
      for (const map of [this.buckets, this.mentionableBuckets]) {
        for (const [id, { usedAt }] of map) {
          if (now - usedAt >= BUCKET_IDLE_MS) map.delete(id);
        }
      }

      this.sweptAt = now;
    }

    const entry = buckets.get(userId) ?? {
      bucket: new TokenBucket({
        capacity: perMinute,
        now: this.now,
        rate: perMinute / 60,
      }),
      usedAt: now,
    };

    entry.usedAt = now;
    buckets.set(userId, entry);

    return entry.bucket.take(1);
  }
}

export { DocumentCommentService };
