import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

// POST /documents/{archive,unarchive,trash,restore} (ADR-0011, decision 5):
// 1 to BULK_IDS_MAX document ids, each a UUID, none twice. An id is
// lowercased first, so the same id in two cases is a repeat too, not two
// ids of which the database finds one.
const documentBulk = z.strictObject({
  ids: z
    .array(z.uuid().transform((id) => id.toLowerCase()))
    .min(1)
    .max(DocumentValidationRule.BULK_IDS_MAX)
    .refine((ids) => new Set(ids).size === ids.length),
});

export { documentBulk };
