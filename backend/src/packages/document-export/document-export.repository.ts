import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { documentAttachmentModel as attachments } from "../document-attachments/document-attachment.model";
import { documentMemberModel } from "../document-sharing/document-member.model";
import { documentModel } from "../documents/document.model";
import { readableBy } from "../documents/document.repository";
import { spaceFolderModel } from "../spaces/space-folder.model";
import { spaceModel } from "../spaces/space.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type ExportAttachmentRow = {
  id: string;
  name: string;
  sizeBytes: number;
  storageKey: string;
};

type ExportDocumentRow = {
  archivedAt: Date | null;
  folderId: null | string;
  folderName: null | string;
  id: string;
  spaceId: null | string;
  spaceName: null | string;
  title: string;
  trashedAt: Date | null;
};

// How a batch is read: the documents the caller may read and that are not in
// Trash (a selection, a space), or the caller's own in any state (the whole
// account).
type ContentAccess = "owned" | "readable";

class DocumentExportRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // The rows of the attachments the content names, inside the document: an
  // id of another document's attachment is simply not found.
  public async findAttachments({
    documentId,
    ids,
  }: {
    documentId: string;
    ids: readonly string[];
  }): Promise<ExportAttachmentRow[]> {
    if (ids.length === 0) {
      return [];
    }

    return await this.client
      .select({
        id: attachments.id,
        name: attachments.name,
        sizeBytes: attachments.sizeBytes,
        storageKey: attachments.storageKey,
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.documentId, documentId),
          inArray(attachments.id, [...ids]),
        ),
      );
  }

  // The caller's own documents in any state, with the place of each: the
  // plan of the account export. No content, no lock.
  public async findOwned(userId: string): Promise<ExportDocumentRow[]> {
    return await this.client
      .select({
        id: documentModel.id,
        title: documentModel.title,
        archivedAt: documentModel.archivedAt,
        trashedAt: documentModel.trashedAt,
        spaceId: spaceModel.id,
        spaceName: spaceModel.name,
        folderId: spaceFolderModel.id,
        folderName: spaceFolderModel.name,
      })
      .from(documentModel)
      .leftJoin(spaceModel, eq(spaceModel.id, documentModel.spaceId))
      .leftJoin(
        spaceFolderModel,
        eq(spaceFolderModel.id, documentModel.folderId),
      )
      .where(eq(documentModel.ownerId, userId))
      .orderBy(asc(documentModel.createdAt), asc(documentModel.id));
  }

  // The ids among `ids` the caller may read now, with title and state: a
  // missing one is the caller's 404. A member never sees a document in
  // Trash; the owner's comes back with `trashedAt`.
  public async findReadable({
    ids,
    userId,
  }: {
    ids: readonly string[];
    userId: string;
  }): Promise<ExportDocumentRow[]> {
    return await this.readableRows(
      and(inArray(documentModel.id, [...ids]), readableBy(userId)),
      userId,
    );
  }

  // The documents of one space the caller may read, not in Trash.
  public async findReadableInSpace({
    spaceId,
    userId,
  }: {
    spaceId: string;
    userId: string;
  }): Promise<ExportDocumentRow[]> {
    return await this.readableRows(
      and(
        eq(documentModel.spaceId, spaceId),
        isNull(documentModel.trashedAt),
        readableBy(userId),
      ),
      userId,
    );
  }

  // The content of a batch, access checked again in the same read: what the
  // caller may no longer read (revoked, trashed, deleted meanwhile) is not
  // returned, and nothing is locked.
  public async findContents({
    access,
    ids,
    userId,
  }: {
    access: ContentAccess;
    ids: readonly string[];
    userId: string;
  }): Promise<
    { content: typeof documentModel.$inferSelect.content; id: string }[]
  > {
    if (ids.length === 0) {
      return [];
    }

    const query = this.client
      .select({ id: documentModel.id, content: documentModel.content })
      .from(documentModel);

    if (access === "owned") {
      return await query.where(
        and(
          inArray(documentModel.id, [...ids]),
          eq(documentModel.ownerId, userId),
        ),
      );
    }

    return await query
      .leftJoin(
        documentMemberModel,
        and(
          eq(documentMemberModel.documentId, documentModel.id),
          eq(documentMemberModel.userId, userId),
        ),
      )
      .where(
        and(
          inArray(documentModel.id, [...ids]),
          isNull(documentModel.trashedAt),
          readableBy(userId),
        ),
      );
  }

  private async readableRows(
    condition: ReturnType<typeof and>,
    userId: string,
  ): Promise<ExportDocumentRow[]> {
    return await this.client
      .select({
        id: documentModel.id,
        title: documentModel.title,
        archivedAt: documentModel.archivedAt,
        trashedAt: documentModel.trashedAt,
        spaceId: documentModel.spaceId,
        spaceName: spaceModel.name,
        folderId: documentModel.folderId,
        folderName: spaceFolderModel.name,
      })
      .from(documentModel)
      .leftJoin(
        documentMemberModel,
        and(
          eq(documentMemberModel.documentId, documentModel.id),
          eq(documentMemberModel.userId, userId),
        ),
      )
      .leftJoin(spaceModel, eq(spaceModel.id, documentModel.spaceId))
      .leftJoin(
        spaceFolderModel,
        eq(spaceFolderModel.id, documentModel.folderId),
      )
      .where(condition)
      .orderBy(asc(documentModel.createdAt), asc(documentModel.id));
  }
}

export {
  type ContentAccess,
  DocumentExportRepository,
  type ExportAttachmentRow,
  type ExportDocumentRow,
};
