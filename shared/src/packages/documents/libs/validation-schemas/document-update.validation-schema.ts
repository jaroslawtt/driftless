import { z } from "zod";
import { documentCreate } from "./document-create.validation-schema";

// PATCH /documents/:id: the whole document again, with the version the
// client's copy started from (ADR-0007, decision 3). A version other than
// the stored one is a 409 and nothing is written.
const documentUpdate = documentCreate.extend({
  // PostgreSQL integer: a larger number would fail the query with a 500.
  version: z.int32().min(1),
});

export { documentUpdate };
