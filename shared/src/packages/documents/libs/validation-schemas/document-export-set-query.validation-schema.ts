import { z } from "zod";
import {
  DocumentExportFormat,
  DocumentExportScope,
  DocumentValidationRule,
} from "../enums/enums";

const format = z.enum([
  DocumentExportFormat.MARKDOWN,
  DocumentExportFormat.HTML,
]);
const preflight = z.literal("1").optional();
const lowerUuid = z.uuid().refine((id) => id === id.toLowerCase());

// `ids=<uuid>,<uuid>`: 1 to BULK_IDS_MAX lowercase UUIDs, none twice.
const ids = z
  .string()
  .transform((value) => value.split(","))
  .pipe(
    z
      .array(lowerUuid)
      .min(1)
      .max(DocumentValidationRule.BULK_IDS_MAX)
      .refine((values) => new Set(values).size === values.length),
  );

// GET /documents/export (ADR-0025, decision 8): `selection` takes `ids`,
// `space` takes `space`, `account` takes neither; any other or repeated key
// is refused.
const documentExportSetQuery = z.discriminatedUnion("scope", [
  z.strictObject({
    scope: z.literal(DocumentExportScope.SELECTION),
    format,
    ids,
    preflight,
  }),
  z.strictObject({
    scope: z.literal(DocumentExportScope.SPACE),
    format,
    space: lowerUuid,
    preflight,
  }),
  z.strictObject({
    scope: z.literal(DocumentExportScope.ACCOUNT),
    format,
    preflight,
  }),
]);

export { documentExportSetQuery };
