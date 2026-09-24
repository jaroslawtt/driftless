import { z } from "zod";
import { documentCreate } from "./document-create.validation-schema";

// PATCH /documents/:id: the whole document again, with the version the
// client's copy started from (ADR-0007, decision 3). A version other than
// the stored one is a 409 and nothing is written.
const documentUpdate = documentCreate.extend({
  version: z.int().min(1),
});

export { documentUpdate };
