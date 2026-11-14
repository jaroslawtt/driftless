import { type z } from "zod";
import { type documentVersionDeleteValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionDeleteRequestDto = z.infer<
  typeof documentVersionDeleteValidationSchema
>;
export { type DocumentVersionDeleteRequestDto };
