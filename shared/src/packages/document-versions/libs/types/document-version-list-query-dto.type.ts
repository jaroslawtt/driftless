import { type z } from "zod";
import { type documentVersionListQueryValidationSchema } from "../validation-schemas/validation-schemas";
type DocumentVersionListQueryDto = z.infer<
  typeof documentVersionListQueryValidationSchema
>;
export { type DocumentVersionListQueryDto };
