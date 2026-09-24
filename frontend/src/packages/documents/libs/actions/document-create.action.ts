"use server";
import { ApiPath, documentCreateValidationSchema } from "@shared/index";
import { type z } from "zod";
import { toDocumentSaveResponse } from "../helpers/helpers";
import { type DocumentSaveResponse } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";
import { type ActionResult } from "~/libs/types/types";

// Creates a document from the new document's first edit (ADR-0007, decision
// 5): POST /documents with the session's Authorization header, which the
// session package adds on the Next server, so the token never reaches the
// browser. Anyone can call a server action with any argument, so the payload
// is checked against the shared schema before it is sent, and the answer
// before it is passed on. A 401 redirects to /session-expired inside
// requestApiWithSession; every other failure is an error result.
const documentCreateAction = async (
  payload: z.input<typeof documentCreateValidationSchema>,
): Promise<ActionResult<DocumentSaveResponse>> => {
  const request = documentCreateValidationSchema.safeParse(payload);

  if (!request.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  const result = await requestApiWithSession(ApiPath.DOCUMENTS, {
    method: "POST",
    body: request.data,
  });

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  const response = toDocumentSaveResponse(result.data);

  return response === null
    ? { status: "error", message: GENERIC_ERROR_MESSAGE }
    : { status: "success", data: response };
};

export { documentCreateAction };
