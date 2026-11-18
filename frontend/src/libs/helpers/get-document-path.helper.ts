import { AppRoute } from "~/libs/enums/enums";

// The URL of one document's page: AppRoute.DOCUMENT with its `:id` filled
// in. The id is encoded, so it always stays a single path segment.
const getDocumentPath = (id: string): string => {
  return AppRoute.DOCUMENT.replace(":id", encodeURIComponent(id));
};

// The URL of one document's print page (ADR-0025, decision 3).
const getDocumentPrintPath = (id: string): string => {
  return AppRoute.DOCUMENT_PRINT.replace(":id", encodeURIComponent(id));
};

export { getDocumentPath, getDocumentPrintPath };
