import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

// One row of a document list: no content, its first lines as `excerpt`
// (getDocumentExcerpt) instead.
const documentSummary = z.object({
  id: z.string(),
  title: z.string(),
  excerpt: z.string(),
  version: z.int().min(1),
  // ISO 8601: JSON has no Date.
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

// GET /documents: one page of the caller's documents, the most recently
// updated first, and how many they have in all.
const documentListResponse = z.object({
  items: z.array(documentSummary),
  total: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1).max(DocumentValidationRule.PAGE_SIZE_MAX),
});

export { documentListResponse, documentSummary };
