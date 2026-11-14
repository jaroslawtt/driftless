import { z } from "zod";
import { documentContentValidationSchema } from "../../../documents/documents";
import { documentVersionMetadataValidationSchema } from "./document-version-metadata.validation-schema";
const documentVersionDetailValidationSchema = z.discriminatedUnion(
  "compatible",
  [
    z.strictObject({
      version: documentVersionMetadataValidationSchema,
      compatible: z.literal(true),
      content: documentContentValidationSchema,
    }),
    z.strictObject({
      version: documentVersionMetadataValidationSchema,
      compatible: z.literal(false),
      reason: z.literal("unsupported-schema"),
    }),
  ],
);
export { documentVersionDetailValidationSchema };
