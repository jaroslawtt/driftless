import { ApiPath, DocumentsApiPath } from "@shared/index";

// The backend path of one document, GET and PATCH /documents/:id. The id
// comes from the URL or from the browser, so it is encoded: it always stays
// one path segment and can never point at another route.
const getDocumentApiPath = (id: string): string => {
  return `${ApiPath.DOCUMENTS}${DocumentsApiPath.$ID.replace(
    ":id",
    encodeURIComponent(id),
  )}`;
};

export { getDocumentApiPath };
