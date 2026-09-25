import { z } from "zod";
import { DocumentValidationRule } from "../enums/enums";

// Digits only: "1e1", "1.0", " 2" and "" are refused rather than coerced.
// z.int() then refuses a number past Number.MAX_SAFE_INTEGER.
const positiveInteger = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.int().min(1));

// The query string of GET /documents. A missing key takes its default; one
// present but invalid is a 422.
const documentListQuery = z.object({
  page: positiveInteger.optional().default(1),
  pageSize: positiveInteger
    .pipe(z.int().max(DocumentValidationRule.PAGE_SIZE_MAX))
    .optional()
    .default(DocumentValidationRule.PAGE_SIZE_DEFAULT),
});

export { documentListQuery };
