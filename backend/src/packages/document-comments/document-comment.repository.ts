import { DocumentAccess, DocumentCommentStatus } from "@shared/index";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { documentMemberModel } from "../document-sharing/document-member.model";
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";
import { documentCommentThreadModel as threads } from "./document-comment-thread.model";
import { documentCommentModel as comments } from "./document-comment.model";
import { DocumentCommentError } from "./libs/exceptions/exceptions";
import {
  type CommentAccess,
  type CommentPerson,
  type CommentRow,
  type CommentThreadRow,
  type CommentWithAuthor,
  type ThreadWithPeople,
} from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type Accessed = { documentId: string; userId: string };

const threadAuthor = alias(userModel, "thread_author");
const threadResolver = alias(userModel, "thread_resolver");
const commentAuthor = alias(userModel, "comment_author");

const toPerson = (id: null | string, fullName: null | string): CommentPerson =>
  id === null || fullName === null ? null : { id, fullName };

// `updated_at` as the cursor of the resolved pages, with its microseconds.
const cursorColumn = sql<string>`to_char(${threads.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_' || ${threads.id}::text`;

const threadColumns = {
  thread: threads,
  authorId: threadAuthor.id,
  authorName: threadAuthor.fullName,
  resolverId: threadResolver.id,
  resolverName: threadResolver.fullName,
  cursor: cursorColumn,
};

const toThread = (row: {
  thread: CommentThreadRow;
  authorId: null | string;
  authorName: null | string;
  resolverId: null | string;
  resolverName: null | string;
  cursor: string;
}): ThreadWithPeople => ({
  thread: row.thread,
  author: toPerson(row.authorId, row.authorName),
  resolver: toPerson(row.resolverId, row.resolverName),
  cursor: row.cursor,
});

class DocumentCommentRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // The caller's current access, read in the transaction the callback runs
  // in. Trash is "not found" for everyone, the owner too; archive changes
  // nothing (ADR-0019, decision 6). The documents row is read, not locked:
  // a lock would hold the room's writes (decision 8).
  public async withAccess<T>(
    { documentId, userId }: Accessed,
    callback: (
      access: CommentAccess,
      repository: DocumentCommentRepository,
    ) => Promise<T>,
  ): Promise<T> {
    return await this.client.transaction(async (executor) => {
      const [row] = await executor
        .select({
          ownerId: documentModel.ownerId,
          generation: documentModel.generation,
          trashedAt: documentModel.trashedAt,
        })
        .from(documentModel)
        .where(eq(documentModel.id, documentId));

      if (row === undefined || row.trashedAt !== null) {
        throw new DocumentCommentError("not-found");
      }

      const [member] =
        row.ownerId === userId
          ? []
          : await executor
              .select({ role: documentMemberModel.role })
              .from(documentMemberModel)
              .where(
                and(
                  eq(documentMemberModel.documentId, documentId),
                  eq(documentMemberModel.userId, userId),
                ),
              );
      const access =
        row.ownerId === userId ? DocumentAccess.OWNER : member?.role;

      if (access === undefined) throw new DocumentCommentError("not-found");

      return await callback(
        {
          documentId,
          ownerId: row.ownerId,
          generation: row.generation,
          access,
        },
        new DocumentCommentRepository(executor),
      );
    });
  }

  // Serializes the limit checks of one document (ADR-0019, decision 8). The
  // first lock of a write: the document, then the thread.
  public async lockDocumentComments(documentId: string): Promise<void> {
    await this.client.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`document-comments:${documentId}`}, 0))`,
    );
  }

  public async countThreads(
    documentId: string,
  ): Promise<{ open: number; total: number }> {
    const [row] = await this.client
      .select({
        total: count(),
        open: count(sql`case when ${threads.status} = 'open' then 1 end`),
      })
      .from(threads)
      .where(eq(threads.documentId, documentId));

    return { open: row?.open ?? 0, total: row?.total ?? 0 };
  }

  public async countComments(threadId: string): Promise<number> {
    const [row] = await this.client
      .select({ value: count() })
      .from(comments)
      .where(eq(comments.threadId, threadId));

    return row?.value ?? 0;
  }

  public async countCommentsOfOthers({
    threadId,
    userId,
  }: {
    threadId: string;
    userId: string;
  }): Promise<number> {
    const [row] = await this.client
      .select({ value: count() })
      .from(comments)
      .where(
        and(
          eq(comments.threadId, threadId),
          or(isNull(comments.authorId), ne(comments.authorId, userId)),
        ),
      );

    return row?.value ?? 0;
  }

  public async findThread(
    { documentId, threadId }: { documentId: string; threadId: string },
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | ThreadWithPeople> {
    const query = this.client
      .select(threadColumns)
      .from(threads)
      .leftJoin(threadAuthor, eq(threadAuthor.id, threads.authorId))
      .leftJoin(threadResolver, eq(threadResolver.id, threads.resolvedBy))
      .where(and(eq(threads.id, threadId), eq(threads.documentId, documentId)));

    // FOR UPDATE cannot lock the nullable side of an outer join.
    const [row] = lock
      ? await query.for("update", { of: threads })
      : await query;

    return row === undefined ? null : toThread(row);
  }

  public async findThreadByRequest({
    authorId,
    documentId,
    requestId,
  }: {
    authorId: string;
    documentId: string;
    requestId: string;
  }): Promise<null | ThreadWithPeople> {
    const [row] = await this.client
      .select(threadColumns)
      .from(threads)
      .leftJoin(threadAuthor, eq(threadAuthor.id, threads.authorId))
      .leftJoin(threadResolver, eq(threadResolver.id, threads.resolvedBy))
      .where(
        and(
          eq(threads.documentId, documentId),
          eq(threads.authorId, authorId),
          eq(threads.requestId, requestId),
        ),
      );

    return row === undefined ? null : toThread(row);
  }

  public async findCommentByRequest({
    authorId,
    requestId,
    threadId,
  }: {
    authorId: string;
    requestId: string;
    threadId: string;
  }): Promise<CommentRow | null> {
    const [row] = await this.client
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.threadId, threadId),
          eq(comments.authorId, authorId),
          eq(comments.requestId, requestId),
        ),
      );

    return row ?? null;
  }

  public async findComments(threadId: string): Promise<CommentWithAuthor[]> {
    const rows = await this.client
      .select({
        comment: comments,
        authorId: commentAuthor.id,
        authorName: commentAuthor.fullName,
      })
      .from(comments)
      .leftJoin(commentAuthor, eq(commentAuthor.id, comments.authorId))
      .where(eq(comments.threadId, threadId))
      .orderBy(asc(comments.createdAt), asc(comments.id));

    return rows.map((row) => ({
      comment: row.comment,
      author: toPerson(row.authorId, row.authorName),
    }));
  }

  // Open threads whole (at most 200 by the limit), by creation order.
  public async listOpen(documentId: string): Promise<ThreadWithPeople[]> {
    const rows = await this.client
      .select(threadColumns)
      .from(threads)
      .leftJoin(threadAuthor, eq(threadAuthor.id, threads.authorId))
      .leftJoin(threadResolver, eq(threadResolver.id, threads.resolvedBy))
      .where(
        and(
          eq(threads.documentId, documentId),
          eq(threads.status, DocumentCommentStatus.OPEN),
        ),
      )
      .orderBy(asc(threads.createdAt), asc(threads.id));

    return rows.map(toThread);
  }

  // Resolved threads, `(updated_at, id)` descending, one row past the page to
  // tell whether another page follows. `before` is a cursor the schema made.
  public async listResolved({
    before,
    documentId,
    limit,
  }: {
    before: string | undefined;
    documentId: string;
    limit: number;
  }): Promise<ThreadWithPeople[]> {
    const [timestamp, id] = before?.split("_") ?? [];
    const rows = await this.client
      .select(threadColumns)
      .from(threads)
      .leftJoin(threadAuthor, eq(threadAuthor.id, threads.authorId))
      .leftJoin(threadResolver, eq(threadResolver.id, threads.resolvedBy))
      .where(
        and(
          eq(threads.documentId, documentId),
          eq(threads.status, DocumentCommentStatus.RESOLVED),
          timestamp === undefined || id === undefined
            ? undefined
            : sql`(${threads.updatedAt}, ${threads.id}) < (${timestamp}::timestamptz, ${id}::uuid)`,
        ),
      )
      .orderBy(desc(threads.updatedAt), desc(threads.id))
      .limit(limit + 1);

    return rows.map(toThread);
  }

  // The number of comments and the first one of each thread.
  public async summarize(
    threadIds: string[],
  ): Promise<Map<string, { count: number; first: CommentWithAuthor }>> {
    const result = new Map<
      string,
      { count: number; first: CommentWithAuthor }
    >();

    if (threadIds.length === 0) return result;

    const counts = await this.client
      .select({ threadId: comments.threadId, value: count() })
      .from(comments)
      .where(inArray(comments.threadId, threadIds))
      .groupBy(comments.threadId);
    const firsts = await this.client
      .selectDistinctOn([comments.threadId], {
        comment: comments,
        authorId: commentAuthor.id,
        authorName: commentAuthor.fullName,
      })
      .from(comments)
      .leftJoin(commentAuthor, eq(commentAuthor.id, comments.authorId))
      .where(inArray(comments.threadId, threadIds))
      .orderBy(comments.threadId, asc(comments.createdAt), asc(comments.id));

    for (const first of firsts) {
      result.set(first.comment.threadId, {
        count:
          counts.find(({ threadId }) => threadId === first.comment.threadId)
            ?.value ?? 1,
        first: {
          comment: first.comment,
          author: toPerson(first.authorId, first.authorName),
        },
      });
    }

    return result;
  }

  public async insertThread(
    values: Pick<
      typeof threads.$inferInsert,
      | "anchorEnd"
      | "anchorStart"
      | "authorId"
      | "documentId"
      | "generation"
      | "quote"
      | "requestId"
    >,
  ): Promise<string> {
    const [row] = await this.client
      .insert(threads)
      .values(values)
      .returning({ id: threads.id });

    if (row === undefined) throw new Error("Thread insert returned no row");

    return row.id;
  }

  public async insertComment(
    values: Pick<
      typeof comments.$inferInsert,
      "authorId" | "body" | "requestId" | "threadId"
    >,
  ): Promise<string> {
    const [row] = await this.client
      .insert(comments)
      .values({ ...values, createdAt: sql`clock_timestamp()` })
      .returning({ id: comments.id });

    if (row === undefined)
      throw new Error("Inserting a comment returned no row");

    return row.id;
  }

  public async updateCommentBody({
    body,
    commentId,
  }: {
    body: string;
    commentId: string;
  }): Promise<void> {
    await this.client
      .update(comments)
      .set({ body, editedAt: sql`clock_timestamp()` })
      .where(eq(comments.id, commentId));
  }

  public async findComment({
    commentId,
    threadId,
  }: {
    commentId: string;
    threadId: string;
  }): Promise<CommentRow | null> {
    const [row] = await this.client
      .select()
      .from(comments)
      .where(and(eq(comments.id, commentId), eq(comments.threadId, threadId)));

    return row ?? null;
  }

  public async deleteComment(commentId: string): Promise<void> {
    await this.client.delete(comments).where(eq(comments.id, commentId));
  }

  public async deleteThread(threadId: string): Promise<void> {
    await this.client.delete(threads).where(eq(threads.id, threadId));
  }

  // Every real change of a thread raises its version and `updated_at`
  // (ADR-0019, decision 8). Returns the new version.
  public async touchThread(
    threadId: string,
    change: Partial<
      Pick<typeof threads.$inferInsert, "resolvedAt" | "resolvedBy" | "status">
    > = {},
  ): Promise<number> {
    const [row] = await this.client
      .update(threads)
      .set({
        ...change,
        version: sql`${threads.version} + 1`,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(eq(threads.id, threadId))
      .returning({ version: threads.version });

    if (row === undefined) throw new Error("Thread update returned no row");

    return row.version;
  }
}

export { DocumentCommentRepository };
