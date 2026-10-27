import { type z } from "zod";
import { type localCopyEntryValidationSchema } from "../validation-schemas/validation-schemas";

type LocalCopyEntry = z.infer<typeof localCopyEntryValidationSchema>;

export { type LocalCopyEntry };
