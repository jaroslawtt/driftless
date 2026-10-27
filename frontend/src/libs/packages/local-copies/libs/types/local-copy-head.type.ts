import { type z } from "zod";
import { type localCopyHeadValidationSchema } from "../validation-schemas/validation-schemas";

type LocalCopyHead = z.infer<typeof localCopyHeadValidationSchema>;

export { type LocalCopyHead };
