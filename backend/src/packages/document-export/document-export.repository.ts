import { and, eq, inArray } from "drizzle-orm";
import { documentAttachmentModel as attachments } from "../document-attachments/document-attachment.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

type ExportAttachmentRow = {
  id: string;
  name: string;
  storageKey: string;
};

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
}

export { DocumentExportRepository, type ExportAttachmentRow };
