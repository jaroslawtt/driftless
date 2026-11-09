import { type z } from "zod";
import { type documentVersionDetailValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionDetailResponseDto = z.infer<
  typeof documentVersionDetailValidationSchema
>;
export { type DocumentVersionDetailResponseDto };
