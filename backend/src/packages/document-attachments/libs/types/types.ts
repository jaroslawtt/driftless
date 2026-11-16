import { type DocumentAccessValue } from "@shared/index";
import { type documentAttachmentModel } from "../../document-attachment.model";

type AttachmentRow = typeof documentAttachmentModel.$inferSelect;
type AttachmentInsert = typeof documentAttachmentModel.$inferInsert;
type AttachmentAccess = {
  documentId: string;
  ownerId: string;
  access: DocumentAccessValue;
};

export { type AttachmentAccess, type AttachmentInsert, type AttachmentRow };
