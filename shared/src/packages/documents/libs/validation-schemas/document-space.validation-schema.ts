import { z } from "zod";

// Where a document is placed (ADR-0020, decision 3): the space and, inside
// it, a folder or null for the space's root. Only the owner's own spaces are
// named; for anyone else, and for a document outside every space, the field
// is null.
const documentSpace = z.object({
  id: z.string(),
  name: z.string(),
  folder: z.object({ id: z.string(), name: z.string() }).nullable(),
});

export { documentSpace };
