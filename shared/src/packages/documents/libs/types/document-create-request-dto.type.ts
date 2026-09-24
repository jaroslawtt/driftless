import { type z } from "zod";
import { type documentCreate } from "../validation-schemas/document-create.validation-schema";

type DocumentCreateRequestDto = z.infer<typeof documentCreate>;

export { type DocumentCreateRequestDto };
