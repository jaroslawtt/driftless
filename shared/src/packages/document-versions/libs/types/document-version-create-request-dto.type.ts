import { type z } from "zod";
import { type documentVersionCreateValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionCreateRequestDto = z.infer<
  typeof documentVersionCreateValidationSchema
>;
export { type DocumentVersionCreateRequestDto };
