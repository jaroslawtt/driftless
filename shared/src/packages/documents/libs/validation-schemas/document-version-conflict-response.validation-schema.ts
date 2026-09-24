import { z } from "zod";

// The 409 of PATCH /documents/:id: the stored version, so the client knows
// its copy is behind (ADR-0007, decision 3).
const documentVersionConflictResponse = z.object({
  message: z.string(),
  version: z.int().min(1),
});

export { documentVersionConflictResponse };
