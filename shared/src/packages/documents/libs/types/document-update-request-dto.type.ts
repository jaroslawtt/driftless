import { type z } from "zod";
import { type documentUpdate } from "../validation-schemas/document-update.validation-schema";

type DocumentUpdateRequestDto = z.infer<typeof documentUpdate>;

export { type DocumentUpdateRequestDto };
