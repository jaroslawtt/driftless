import { DocumentAccess } from "@shared/index";
import { getDocumentAttachmentIds } from "@shared/index";
import { and, asc, count, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { documentPublicationModel } from "../document-publications/document-publication.model";
import { documentMemberModel } from "../document-sharing/document-member.model";
import { documentVersionModel } from "../document-versions/document-version.model";
import { documentModel } from "../documents/document.model";
import { documentAttachmentModel as attachments } from "./document-attachment.model";
import { DocumentAttachmentError } from "./libs/exceptions/exceptions";
import {
  type AttachmentAccess,
  type AttachmentInsert,
  type AttachmentRow,
} from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type Accessed = { documentId: string; userId: string };

class DocumentAttachmentRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // The caller's current access, read in the transaction the callback runs
  // in. Trash is "not found" for everyone, the owner too; archive changes
  // nothing (ADR-0022, decision 9). The documents row is read, not locked:
  // a lock would hold the room's writes.
  public async withAccess<T>(
    { documentId, userId }: Accessed,
    callback: (
      access: AttachmentAccess,
      repository: DocumentAttachmentRepository,
    ) => Promise<T>,
  ): Promise<T> {
    return await this.client.transaction(async (executor) => {
      const [row] = await executor
        .select({
          ownerId: documentModel.ownerId,
          trashedAt: documentModel.trashedAt,
        })
        .from(documentModel)
        .where(eq(documentModel.id, documentId));

      if (row === undefined || row.trashedAt !== null) {
        throw new DocumentAttachmentError("not-found");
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

      if (access === undefined) throw new DocumentAttachmentError("not-found");

      return await callback(
        { documentId, ownerId: row.ownerId, access },
        new DocumentAttachmentRepository(executor),
      );
    });
  }

  // The document's lock, then the owner's: one order everywhere, so two
  // uploads into different documents of one owner never wait for each other
  // in a cycle (ADR-0022, decision 8).
  public async lockDocument(documentId: string): Promise<void> {
    await this.client.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`attachments:${documentId}`}, 0))`,
    );
  }

  public async lockOwner(ownerId: string): Promise<void> {
    await this.client.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`attachments-owner:${ownerId}`}, 0))`,
    );
  }

  public async totalOfDocument(
    documentId: string,
  ): Promise<{ bytes: number; count: number }> {
    const [row] = await this.client
      .select({
        count: count(),
        bytes: sql<string>`coalesce(sum(${attachments.sizeBytes}), 0)`,
      })
      .from(attachments)
      .where(eq(attachments.documentId, documentId));

    return { count: row?.count ?? 0, bytes: Number(row?.bytes ?? 0) };
  }

  // Every document of the owner, in any state (ADR-0022, decision 8).
  public async totalOfOwner(ownerId: string): Promise<number> {
    const [row] = await this.client
      .select({
        bytes: sql<string>`coalesce(sum(${attachments.sizeBytes}), 0)`,
      })
      .from(attachments)
      .innerJoin(documentModel, eq(documentModel.id, attachments.documentId))
      .where(eq(documentModel.ownerId, ownerId));

    return Number(row?.bytes ?? 0);
  }

  public async insert(values: AttachmentInsert): Promise<AttachmentRow> {
    const [row] = await this.client
      .insert(attachments)
      .values(values)
      .returning();

    if (row === undefined) throw new Error("Attachment was not inserted");

    return row;
  }

  public async list(documentId: string): Promise<AttachmentRow[]> {
    return await this.client
      .select()
      .from(attachments)
      .where(eq(attachments.documentId, documentId))
      .orderBy(asc(attachments.createdAt), asc(attachments.id));
  }

  // Only inside the document: another document's attachment is not found.
  public async find({
    attachmentId,
    documentId,
  }: {
    attachmentId: string;
    documentId: string;
  }): Promise<AttachmentRow | null> {
    const [row] = await this.client
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.documentId, documentId),
        ),
      );

    return row ?? null;
  }

  // Where an attachment lives, to check the caller's access to that
  // document before a copy.
  public async findDocumentId(attachmentId: string): Promise<null | string> {
    const [row] = await this.client
      .select({ documentId: attachments.documentId })
      .from(attachments)
      .where(eq(attachments.id, attachmentId));

    return row?.documentId ?? null;
  }

  // The sweeper's run lock: one run at a time across processes (ADR-0022,
  // decision 6). A transaction-level lock, so it is let go with the
  // transaction even if the process dies; the transaction only waits, it
  // holds no row. Not got: the callback does not run and the answer is null.
  public async tryWithSweepLock<T>(
    callback: () => Promise<T>,
  ): Promise<{ result: T } | null> {
    return await this.client.transaction(async (executor) => {
      const [row] = await executor.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(hashtextextended('attachment-sweeper', 0)) as locked`,
      );

      if (row?.locked !== true) return null;

      return { result: await callback() };
    });
  }

  // Up to `limit` ids of documents (any state) that have an attachment
  // created before `cutoff`, by id after `after`.
  public async findDocumentIdsWithAttachmentsBefore({
    after,
    cutoff,
    limit,
  }: {
    after: null | string;
    cutoff: Date;
    limit: number;
  }): Promise<string[]> {
    const rows = await this.client
      .selectDistinct({ documentId: attachments.documentId })
      .from(attachments)
      .where(
        and(
          lt(attachments.createdAt, cutoff),
          after === null ? undefined : gt(attachments.documentId, after),
        ),
      )
      .orderBy(attachments.documentId)
      .limit(limit);

    return rows.map(({ documentId }) => documentId);
  }

  // Pass 1 of the sweeper for one document: deletes its attachments created
  // before `cutoff` that neither the current content nor any stored version
  // names, and returns their storage keys (the files go after the commit).
  // The document's attachment lock is taken as an upload takes it, so a
  // limit check never counts a row going away. The content and the versions
  // are read, never locked: a room's write does not wait (the row is read
  // outside any `FOR UPDATE`). A reference added after the read is covered
  // by the age: a row this old was inserted days ago.
  public async deleteUnreferencedBefore({
    cutoff,
    documentId,
  }: {
    cutoff: Date;
    documentId: string;
  }): Promise<string[]> {
    return await this.client.transaction(async (executor) => {
      const repository = new DocumentAttachmentRepository(executor);

      await repository.lockDocument(documentId);

      const old = await executor
        .select({ id: attachments.id })
        .from(attachments)
        .where(
          and(
            eq(attachments.documentId, documentId),
            lt(attachments.createdAt, cutoff),
          ),
        );

      if (old.length === 0) return [];

      const referenced = new Set<string>();
      const [document] = await executor
        .select({ content: documentModel.content })
        .from(documentModel)
        .where(eq(documentModel.id, documentId));

      for (const id of getDocumentAttachmentIds(document?.content)) {
        referenced.add(id);
      }

      const versions = await executor
        .select({ content: documentVersionModel.content })
        .from(documentVersionModel)
        .where(eq(documentVersionModel.documentId, documentId));

      for (const { content } of versions) {
        for (const id of getDocumentAttachmentIds(content)) {
          referenced.add(id);
        }
      }

      // The published snapshot, which a visitor reads (ADR-0029, decision 4),
      // is a reference like a version's content.
      const [publication] = await executor
        .select({ content: documentPublicationModel.content })
        .from(documentPublicationModel)
        .where(eq(documentPublicationModel.documentId, documentId));

      for (const id of getDocumentAttachmentIds(publication?.content)) {
        referenced.add(id);
      }

      const unreferenced = old
        .map(({ id }) => id)
        .filter((id) => !referenced.has(id));

      if (unreferenced.length === 0) return [];

      const deleted = await executor
        .delete(attachments)
        .where(
          and(
            inArray(attachments.id, unreferenced),
            lt(attachments.createdAt, cutoff),
          ),
        )
        .returning({ storageKey: attachments.storageKey });

      return deleted.map(({ storageKey }) => storageKey);
    });
  }

  // Which of these storage keys have a row (pass 2).
  public async findExistingStorageKeys(
    keys: readonly string[],
  ): Promise<Set<string>> {
    if (keys.length === 0) return new Set();

    const rows = await this.client
      .select({ storageKey: attachments.storageKey })
      .from(attachments)
      .where(inArray(attachments.storageKey, [...keys]));

    return new Set(rows.map(({ storageKey }) => storageKey));
  }

  public async delete(attachmentId: string): Promise<void> {
    await this.client
      .delete(attachments)
      .where(eq(attachments.id, attachmentId));
  }
}

export { DocumentAttachmentRepository };
