import { z } from "zod";
import { DocumentVersionLimit } from "../constants/constants";
// Decimal history sequence, exclusive upper bound. No timestamp or offset.
const documentVersionListQueryValidationSchema = z.strictObject({
  before: z
    .string()
    .regex(/^[1-9][0-9]*$/u)
    .refine((value) => Number.isSafeInteger(Number(value)))
    .optional(),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(DocumentVersionLimit.PAGE_SIZE_MAX)
    .default(DocumentVersionLimit.PAGE_SIZE),
});
export { documentVersionListQueryValidationSchema };
