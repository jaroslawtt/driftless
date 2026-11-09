import { type z } from "zod";
import { type documentVersionListValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionListResponseDto = z.infer<
  typeof documentVersionListValidationSchema
>;
export { type DocumentVersionListResponseDto };
