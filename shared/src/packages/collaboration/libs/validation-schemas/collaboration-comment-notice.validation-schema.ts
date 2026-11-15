import { z } from "zod";

// What a COMMENTS room message says (ADR-0019, decision 3): which thread
// changed, the version it has now (the next one for a deleted thread) and
// whether it was deleted. No text and no names. The server writes it with
// lib0 (`varUint 5`, `varString threadId`, `varUint version`, `varUint
// flags`, bit 0 = deleted) and the browser checks what it decoded with this.
const collaborationCommentNoticeValidationSchema = z.strictObject({
  threadId: z.uuid(),
  version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  deleted: z.boolean(),
});

export { collaborationCommentNoticeValidationSchema };
