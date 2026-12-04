import { type DocumentPublicationState } from "../types/types";
import { documentPublicationGetAction } from "~/packages/document-publications/document-publications";

// One read of the owner's publication (GET /documents/:id/publication,
// ADR-0029): ready with the publication (`null`: not published); off when
// the backend answered 404, which is "web publishing is off"; failed for any
// other refusal (a 500, no network). A throw is the caller's: on the server
// it may be Next's redirect to /session-expired, which must go on.
const readDocumentPublication = async (
  documentId: string,
): Promise<
  | Extract<DocumentPublicationState, { status: "ready" }>
  | { status: "failed" }
  | { status: "off" }
> => {
  const result = await documentPublicationGetAction(documentId);

  if (result.status === "success") {
    return { status: "ready", publication: result.data.publication };
  }

  return result.reason === "not-found"
    ? { status: "off" }
    : { status: "failed" };
};

export { readDocumentPublication };
