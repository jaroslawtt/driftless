import { z } from "zod";
import { documentContentValidationSchema } from "../../../documents/documents";

// POST /documents/:id/versions/restore-preparation answers with the current
// state the owner is shown and an opaque, expiring token that binds the
// confirmation to it (ADR-0017, decision 5, step 1).
const documentVersionRestorePreparationValidationSchema = z.strictObject({
  token: z.string().min(1).max(256),
  expiresAt: z.iso.datetime(),
  generation: z.guid(),
  content: documentContentValidationSchema,
});

// The confirmation: the token, and a UUID the client keeps for a retry of
// the same attempt and replaces for a new decision. The version id is in
// the path.
const documentVersionRestoreValidationSchema = z.strictObject({
  token: z.string().min(1).max(256),
  operationId: z.guid(),
});

const documentVersionRestoreResultValidationSchema = z.strictObject({
  outcome: z.enum(["restored", "already-current"]),
  operationId: z.guid(),
  versionId: z.guid(),
  beforeRestoreVersionId: z.guid().nullable(),
  generation: z.guid(),
  restoredAt: z.iso.datetime(),
});

const documentVersionRestoreErrorValidationSchema = z.strictObject({
  message: z.string(),
  code: z.string(),
});

export {
  documentVersionRestoreErrorValidationSchema,
  documentVersionRestorePreparationValidationSchema,
  documentVersionRestoreResultValidationSchema,
  documentVersionRestoreValidationSchema,
};
