import { type z } from "zod";
import { type localCopyDocumentKeyValidationSchema } from "../validation-schemas/validation-schemas";

type LocalCopyDocumentKey = z.infer<
  typeof localCopyDocumentKeyValidationSchema
>;

export { type LocalCopyDocumentKey };
