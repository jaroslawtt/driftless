import { z } from "zod";
import { documentVersionMetadataValidationSchema } from "./document-version-metadata.validation-schema";
const documentVersionListValidationSchema = z.strictObject({
  items: z.array(documentVersionMetadataValidationSchema),
  nextCursor: z
    .string()
    .regex(/^[1-9][0-9]*$/u)
    .nullable(),
  restoreEnabled: z.literal(false),
});
export { documentVersionListValidationSchema };
