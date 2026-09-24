import { type z } from "zod";
import { type documentVersionConflictResponse } from "../validation-schemas/document-version-conflict-response.validation-schema";

type DocumentVersionConflictResponseDto = z.infer<
  typeof documentVersionConflictResponse
>;

export { type DocumentVersionConflictResponseDto };
