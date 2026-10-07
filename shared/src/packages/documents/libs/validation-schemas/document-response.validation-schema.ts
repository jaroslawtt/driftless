import { z } from "zod";
import { DocumentAccess } from "../enums/enums";
import { sanitizeDocumentContent } from "../helpers/sanitize-document-content/sanitize-document-content.helper";
import { documentContent } from "./document-content.validation-schema";

// What the backend answers to create, read and update. Content that passes
// the request schema comes out of sanitizeDocumentContent unchanged when it
// is already stored content, so the frontend reads it with the same checks.
const documentResponse = z.object({
  id: z.string(),
  title: z.string(),
  content: documentContent.transform(sanitizeDocumentContent),
  version: z.int().min(1),
  // ISO 8601: JSON has no Date.
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  // The caller's access (ADR-0008): the editor shows the toolbar and Share
  // and lets the caller edit by it.
  access: z.enum(DocumentAccess),
});

export { documentResponse };
