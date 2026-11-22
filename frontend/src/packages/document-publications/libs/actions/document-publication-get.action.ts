"use server";
import { documentPublicationResponseValidationSchema } from "@shared/index";
import { requestDocumentPublications } from "../helpers/helpers";
import { type DocumentPublicationsActionResult } from "../types/types";

// Opening the Share dialog: GET /documents/:id/publication, the owner's view
// of the publication (ADR-0029). A 404 is `not-found`: publishing is off.
const documentPublicationGetAction = async (
  documentId: string,
): Promise<
  DocumentPublicationsActionResult<
    (typeof documentPublicationResponseValidationSchema)["_output"]
  >
> => {
  return await requestDocumentPublications({
    documentId,
    options: { method: "GET" },
    response: documentPublicationResponseValidationSchema,
  });
};

export { documentPublicationGetAction };
