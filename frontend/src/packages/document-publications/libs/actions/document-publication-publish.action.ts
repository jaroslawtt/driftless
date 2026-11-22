"use server";
import { documentPublicationValidationSchema } from "@shared/index";
import { z } from "zod";
import { requestDocumentPublications } from "../helpers/helpers";
import { type DocumentPublicationsActionResult } from "../types/types";

// PUT /documents/:id/publication: publishes the document as it is now, or
// replaces the snapshot and keeps the token (ADR-0029, decisions 1 and 2).
const documentPublicationPublishAction = async (
  documentId: string,
): Promise<
  DocumentPublicationsActionResult<
    z.infer<typeof documentPublicationValidationSchema>
  >
> => {
  const result = await requestDocumentPublications({
    documentId,
    options: { method: "PUT", body: {} },
    response: z.strictObject({
      publication: documentPublicationValidationSchema,
    }),
  });

  return result.status === "success"
    ? { status: "success", data: result.data.publication }
    : result;
};

export { documentPublicationPublishAction };
