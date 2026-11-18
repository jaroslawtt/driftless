import { z } from "zod";
import { DocumentExportFormat } from "../enums/enums";

// GET /documents/:id/export (ADR-0025, decisions 7 and 8): `format` is
// required; `preflight=1` asks for the checks only. Any other key, or a
// repeated one, is refused.
const documentExportQuery = z.strictObject({
  format: z.enum([DocumentExportFormat.MARKDOWN, DocumentExportFormat.HTML]),
  preflight: z.literal("1").optional(),
});

export { documentExportQuery };
