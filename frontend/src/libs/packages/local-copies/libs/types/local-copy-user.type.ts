import { type z } from "zod";
import { type localCopyUserValidationSchema } from "../validation-schemas/validation-schemas";

type LocalCopyUser = z.infer<typeof localCopyUserValidationSchema>;

export { type LocalCopyUser };
