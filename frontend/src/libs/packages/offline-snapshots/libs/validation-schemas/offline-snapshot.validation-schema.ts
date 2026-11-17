import { DocumentAccess, documentSpaceValidationSchema } from "@shared/index";
import { z } from "zod";
import { isBytes } from "../helpers/helpers";

// The head of a snapshot as read back: IndexedDB is a boundary like any
// other (another version of the app, an extension or the user may have
// written it), so a head off this shape is no snapshot. Yjs client ids are
// unsigned 32-bit integers.
const offlineSnapshotHeadValidationSchema = z.object({
  userId: z.string().min(1),
  documentId: z.string().min(1),
  // The size of the Y.Doc update, what the budget counts.
  bytes: z.int().nonnegative(),
  title: z.string(),
  excerpt: z.string(),
  // null when the page did not know the owner (a shared document that is
  // not among the recent ones); the list then shows no owner.
  owner: z.object({ email: z.string(), fullName: z.string() }).nullable(),
  access: z.enum(DocumentAccess),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable(),
  trashedAt: z.iso.datetime().nullable(),
  space: documentSpaceValidationSchema.nullable(),
  // ADR-0023, decision 6: null before the first ticket named it.
  generation: z.string().nullable(),
  knownClientIds: z.array(z.int().nonnegative()),
  schemaVersion: z.string().min(1),
  lastOpenedAt: z.number().int().nonnegative(),
  savedAt: z.number().int().nonnegative(),
});

const offlineSnapshotStateValidationSchema = z.object({
  userId: z.string().min(1),
  documentId: z.string().min(1),
  state: z.custom<Uint8Array>(isBytes),
});

const offlineSessionMarkerValidationSchema = z.object({
  userId: z.string().min(1),
  // Milliseconds since the epoch, the end of the session.
  expiresAt: z.number().int().nonnegative(),
  // The greatest Date.now() the app has seen (ADR-0023, decision 5).
  highWaterAt: z.number().int().nonnegative(),
});

export {
  offlineSessionMarkerValidationSchema,
  offlineSnapshotHeadValidationSchema,
  offlineSnapshotStateValidationSchema,
};
