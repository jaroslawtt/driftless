import { z } from "zod";
import {
  UserValidationMessage,
  userEmailValidationSchema,
} from "../../../users/users";

// POST /account/delete (ADR-0024, decisions 5 and 11): the current password,
// read only by length as sign-in reads it, and the account's own email
// typed as a confirmation, by the sign-in rules; the backend compares it
// with the account's address after normalization (422 `email-mismatch`).
const accountDelete = z.strictObject({
  email: userEmailValidationSchema,
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

// GET /account/deletion-summary (ADR-0024, decision 11): what a deletion
// takes with it. `documents` counts the caller's own documents in any state
// (active, archived, in Trash), `sharedDocuments` those of them with at
// least one member, `people` the other users who lose access to something
// (a member of one of those documents or of one of the caller's spaces,
// each once), `spaces` the caller's own spaces.
const accountDeletionSummary = z.strictObject({
  documents: z.number().int().nonnegative(),
  sharedDocuments: z.number().int().nonnegative(),
  people: z.number().int().nonnegative(),
  spaces: z.number().int().nonnegative(),
});

export { accountDelete, accountDeletionSummary };
