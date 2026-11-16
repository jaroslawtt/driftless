import { DocumentAccess } from "@shared/index";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { documentMemberModel } from "../document-sharing/document-member.model";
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

  public async delete(attachmentId: string): Promise<void> {
    await this.client
      .delete(attachments)
      .where(eq(attachments.id, attachmentId));
  }
}

export { DocumentAttachmentRepository };
