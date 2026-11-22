"use server";
import { accountPublicationsResponseValidationSchema } from "@shared/index";
import { type z } from "zod";
import { requestDocumentPublications } from "../helpers/helpers";
import { type DocumentPublicationsActionResult } from "../types/types";

// GET /account/publications: the caller's published pages (ADR-0029). A 404
// is `not-found`: publishing is off and the settings section is not drawn.
const accountPublicationsListAction = async (): Promise<
  DocumentPublicationsActionResult<
    z.infer<typeof accountPublicationsResponseValidationSchema>
  >
> => {
  return await requestDocumentPublications({
    documentId: null,
    options: { method: "GET" },
    response: accountPublicationsResponseValidationSchema,
  });
};

export { accountPublicationsListAction };
