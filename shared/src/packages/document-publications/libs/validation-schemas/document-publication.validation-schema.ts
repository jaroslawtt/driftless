import { z } from "zod";
import { sanitizeDocumentContent } from "../../../documents/libs/helpers/sanitize-document-content/sanitize-document-content.helper";
import { documentContentValidationSchema } from "../../../documents/libs/validation-schemas/validation-schemas";

// PUT takes no fields: the snapshot is read on the server.
const documentPublicationRequestValidationSchema = z.strictObject({});

const documentPublicationValidationSchema = z.strictObject({
  token: z.string().length(43),
  publishedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  // Whether the snapshot equals the document's current content.
  isCurrent: z.boolean(),
});

const documentPublicationResponseValidationSchema = z.strictObject({
  publication: documentPublicationValidationSchema.nullable(),
});

const accountPublicationsResponseValidationSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      documentId: z.uuid(),
      title: z.string(),
      token: z.string().length(43),
      publishedAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  ),
});

// POST /documents/trash: the documents whose publication this request took
// away (ADR-0029, decision 9).
const documentTrashResponseValidationSchema = z.strictObject({
  unpublishedIds: z.array(z.uuid()),
});

// What a guest reads: the snapshot and its two dates, nothing else (ADR-0029,
// decision 5): no document id, owner or token.
const publishedDocumentValidationSchema = z.strictObject({
  title: z.string(),
  content: documentContentValidationSchema.transform(sanitizeDocumentContent),
  publishedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export {
  publishedDocumentValidationSchema,
  accountPublicationsResponseValidationSchema,
  documentPublicationRequestValidationSchema,
  documentPublicationResponseValidationSchema,
  documentPublicationValidationSchema,
  documentTrashResponseValidationSchema,
};
