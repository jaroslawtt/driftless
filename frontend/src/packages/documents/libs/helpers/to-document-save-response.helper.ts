import { documentResponseValidationSchema } from "@shared/index";
import { type DocumentSaveResponse } from "../types/types";

// The backend's answer to a create or an update, checked against the shared
// schema and narrowed to what the browser needs. null when it does not
// match: the action reports the generic error instead of passing it on.
const toDocumentSaveResponse = (data: unknown): DocumentSaveResponse | null => {
  const response = documentResponseValidationSchema.safeParse(data);

  if (!response.success) {
    return null;
  }

  const { id, version, createdAt, updatedAt } = response.data;

  return { id, version, createdAt, updatedAt };
};

export { toDocumentSaveResponse };
