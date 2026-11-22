"use server";
import { z } from "zod";
import { requestDocumentPublications } from "../helpers/helpers";
import { type DocumentPublicationsActionResult } from "../types/types";

// DELETE /documents/:id/publication, 204, also with no publication
// (ADR-0029): the link stops working for good.
const documentPublicationUnpublishAction = async (
  documentId: string,
): Promise<DocumentPublicationsActionResult<null>> => {
  return await requestDocumentPublications({
    documentId,
    options: { method: "DELETE" },
    response: z.null(),
  });
};

export { documentPublicationUnpublishAction };
