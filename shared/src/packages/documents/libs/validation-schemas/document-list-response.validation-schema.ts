import { z } from "zod";
import {
  DocumentAccess,
  DocumentRole,
  DocumentValidationRule,
} from "../enums/enums";

// One row of a document list: no content, its first lines as `excerpt`
// (getDocumentExcerpt) instead. Every row of every list carries its owner
// and the caller's access, `owner` and the caller for their own document
// (ADR-0013, decision 2): `fullName` gives the avatar's initials.
const documentSummary = z.object({
  id: z.string(),
  title: z.string(),
  excerpt: z.string(),
  version: z.int().min(1),
  // ISO 8601: JSON has no Date.
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  // ISO 8601 or null (ADR-0011, decision 4): Trash shows "Deleted … ago"
  // from `trashedAt`.
  archivedAt: z.iso.datetime().nullable(),
  trashedAt: z.iso.datetime().nullable(),
  owner: z.object({ email: z.string(), fullName: z.string() }),
  access: z.enum(DocumentAccess),
});

const listPage = {
  // The documents that match the query's filters; the pages count these.
  total: z.int().min(0),
  // The documents of the list without its filters (ADR-0012, decision 4):
  // equal to `total` when the query has none. 0 is an empty list, a `total`
  // of 0 above it a filter that matched nothing.
  unfilteredTotal: z.int().min(0),
  page: z.int().min(1),
  pageSize: z.int().min(1).max(DocumentValidationRule.PAGE_SIZE_MAX),
};

// GET /documents: one page of the caller's documents (by default their own
// and shared active ones, ADR-0013, decision 1), the most recently updated
// first, and how many they have in all.
const documentListResponse = z.object({
  items: z.array(documentSummary),
  ...listPage,
});

// A row of GET /documents?scope=shared: a document someone shared with the
// caller (ADR-0008), whose access is always a member's role.
const documentSharedSummary = documentSummary.extend({
  access: z.enum(DocumentRole),
});

// GET /documents?scope=shared: the same page as documentListResponse, of
// the documents the caller is a member of.
const documentSharedListResponse = z.object({
  items: z.array(documentSharedSummary),
  ...listPage,
});

export {
  documentListResponse,
  documentSharedListResponse,
  documentSharedSummary,
  documentSummary,
};
