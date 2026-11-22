import { z } from "zod";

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

export {
  accountPublicationsResponseValidationSchema,
  documentPublicationRequestValidationSchema,
  documentPublicationResponseValidationSchema,
  documentPublicationValidationSchema,
  documentTrashResponseValidationSchema,
};
