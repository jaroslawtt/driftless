import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { documentPublicationModel } from "./document-publication.model";
import {
  type DocumentPublicationObject,
  type GuestAttachmentObject,
  type GuestPublicationObject,
  type OwnedPublicationObject,
  type PublishableDocument,
} from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";
import { documentAttachmentModel } from "~/packages/document-attachments/document-attachment.model";
import { documentMemberModel } from "~/packages/document-sharing/document-member.model";
import { documentModel } from "~/packages/documents/document.model";

const publicationColumns = {
  content: documentPublicationModel.content,
  contentHash: documentPublicationModel.contentHash,
  documentId: documentPublicationModel.documentId,
  publishedAt: documentPublicationModel.publishedAt,
  title: documentPublicationModel.title,
  token: documentPublicationModel.token,
  updatedAt: documentPublicationModel.updatedAt,
};

// Web publications (ADR-0029). The service decides who may do what; the
// repository runs the statements in the executor it is handed, so a publish
// shares one transaction with the document's lock.
class DocumentPublicationRepository {
  // The document with the caller's standing towards it. With `lock` the row
  // is read FOR KEY SHARE: it does not block the room's ordinary write (a
  // non-key UPDATE) but conflicts with the FOR UPDATE of a move to Trash, so
  // a publish and a trash never both pass (ADR-0029, decision 9). null for a
  // missing document or one the caller neither owns nor is a member of
  // (membership of a space's documents is a `document_members` row too).
  public async findDocument(
    { documentId, userId }: { documentId: string; userId: string },
    executor: DatabaseExecutor,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | PublishableDocument> {
    const query = executor
      .select({
        content: documentModel.content,
        isMember: sql<boolean>`exists (select 1 from ${documentMemberModel} where ${documentMemberModel.documentId} = ${documentModel.id} and ${documentMemberModel.userId} = ${userId})`,
        isOwner: sql<boolean>`${documentModel.ownerId} = ${userId}`,
        title: documentModel.title,
        trashedAt: documentModel.trashedAt,
      })
      .from(documentModel)
      .where(eq(documentModel.id, documentId))
      .limit(1);
    const [row] = lock
      ? await query.for("key share", { of: documentModel })
      : await query;

    if (row === undefined || !(row.isOwner || row.isMember)) {
      return null;
    }

    return row;
  }

  // The guest's read: the publication of a token whose document is not in
  // Trash (a second guard: Trash deletes the publication in its own
  // transaction). Nothing of the owner is selected.
  public async findLiveByToken(
    token: string,
    executor: DatabaseExecutor,
  ): Promise<GuestPublicationObject | null> {
    const [row] = await executor
      .select({
        content: documentPublicationModel.content,
        documentId: documentPublicationModel.documentId,
        publishedAt: documentPublicationModel.publishedAt,
        title: documentPublicationModel.title,
        updatedAt: documentPublicationModel.updatedAt,
      })
      .from(documentPublicationModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentPublicationModel.documentId),
      )
      .where(
        and(
          eq(documentPublicationModel.token, token),
          isNull(documentModel.trashedAt),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  // An attachment of the document, by id: the caller checks that the
  // snapshot names it.
  public async findAttachment(
    { attachmentId, documentId }: { attachmentId: string; documentId: string },
    executor: DatabaseExecutor,
  ): Promise<GuestAttachmentObject | null> {
    const [row] = await executor
      .select({
        contentType: documentAttachmentModel.contentType,
        kind: documentAttachmentModel.kind,
        name: documentAttachmentModel.name,
        sha256: documentAttachmentModel.sha256,
        sizeBytes: documentAttachmentModel.sizeBytes,
        storageKey: documentAttachmentModel.storageKey,
      })
      .from(documentAttachmentModel)
      .where(
        and(
          eq(documentAttachmentModel.id, attachmentId),
          eq(documentAttachmentModel.documentId, documentId),
        ),
      )
      .limit(1);

    return row ?? null;
  }

  public async find(
    documentId: string,
    executor: DatabaseExecutor,
  ): Promise<DocumentPublicationObject | null> {
    const [row] = await executor
      .select(publicationColumns)
      .from(documentPublicationModel)
      .where(eq(documentPublicationModel.documentId, documentId))
      .limit(1);

    return row ?? null;
  }

  // Creates the publication or replaces its snapshot, keeping the token and
  // `published_at` of an existing one. `created` is whether the row is new
  // (`xmax = 0`: no earlier row version was updated).
  public async upsert(
    {
      content,
      contentHash,
      documentId,
      title,
      token,
    }: Pick<
      DocumentPublicationObject,
      "content" | "contentHash" | "documentId" | "title" | "token"
    >,
    executor: DatabaseExecutor,
  ): Promise<{
    created: boolean;
    publication: DocumentPublicationObject;
  }> {
    const [row] = await executor
      .insert(documentPublicationModel)
      .values({ content, contentHash, documentId, title, token })
      .onConflictDoUpdate({
        target: documentPublicationModel.documentId,
        set: { content, contentHash, title, updatedAt: sql`now()` },
      })
      .returning({
        ...publicationColumns,
        created: sql<boolean>`(xmax = 0)`,
      });

    if (row === undefined) {
      throw new Error("Publication upsert returned no row");
    }

    const { created, ...publication } = row;

    return { created, publication };
  }

  public async delete(
    documentId: string,
    executor: DatabaseExecutor,
  ): Promise<void> {
    await executor
      .delete(documentPublicationModel)
      .where(eq(documentPublicationModel.documentId, documentId));
  }

  // The owner's own published documents, archived ones included (Trash never
  // keeps one), the most recently refreshed first.
  public async findOwned(
    ownerId: string,
    executor: DatabaseExecutor,
  ): Promise<OwnedPublicationObject[]> {
    return await executor
      .select({
        documentId: documentPublicationModel.documentId,
        publishedAt: documentPublicationModel.publishedAt,
        title: documentPublicationModel.title,
        token: documentPublicationModel.token,
        updatedAt: documentPublicationModel.updatedAt,
      })
      .from(documentPublicationModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentPublicationModel.documentId),
      )
      .where(eq(documentModel.ownerId, ownerId))
      .orderBy(
        desc(documentPublicationModel.updatedAt),
        desc(documentPublicationModel.documentId),
      );
  }
}

export { DocumentPublicationRepository };
