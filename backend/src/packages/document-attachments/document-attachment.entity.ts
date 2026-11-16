import { type AttachmentDto } from "@shared/index";
import { type AttachmentRow } from "./libs/types/types";

class DocumentAttachmentEntity {
  private readonly row: AttachmentRow;

  private constructor(row: AttachmentRow) {
    this.row = row;
  }

  public static initialize(row: AttachmentRow): DocumentAttachmentEntity {
    return new DocumentAttachmentEntity(row);
  }

  // Never the storage key or the hash: the client has no use for them.
  public toObject(): AttachmentDto {
    const { row } = this;

    return {
      id: row.id,
      kind: row.kind,
      name: row.name,
      size: row.sizeBytes,
      contentType: row.contentType as AttachmentDto["contentType"],
      width: row.width,
      height: row.height,
    };
  }
}

export { DocumentAttachmentEntity };
