import { type z } from "zod";
import { type documentResponse } from "../validation-schemas/document-response.validation-schema";

type DocumentResponseDto = z.infer<typeof documentResponse>;

export { type DocumentResponseDto };
