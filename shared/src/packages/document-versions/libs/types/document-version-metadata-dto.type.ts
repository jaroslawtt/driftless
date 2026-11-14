import { type z } from "zod";
import { type documentVersionMetadataValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionMetadataDto = z.infer<
  typeof documentVersionMetadataValidationSchema
>;
export { type DocumentVersionMetadataDto };
