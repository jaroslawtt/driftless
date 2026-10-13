"use server";
import { ApiPath, documentCreateValidationSchema } from "@shared/index";
import { type z } from "zod";
import {
  toDocumentSaveFailure,
  toDocumentSaveResponse,
  toRejectedPayloadFailure,
} from "../helpers/helpers";
import { type DocumentCreateActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// Creates a document from the new document's first edit (ADR-0010, decision
// 6): POST /documents with the editor's Y.Doc as base64 state and the
// session's Authorization header, which the session package adds on the
// Next server, so the token never reaches the browser. Anyone can call a
// server action with any argument (null included), so the payload is
// checked against the shared schema before it is sent, and the answer
// before it is passed on. A 401 redirects to /session-expired inside
// requestApiWithSession; a 413 or a 422, and a payload the schema refuses,
// come back as their own results (toDocumentSaveFailure), every other
// failure — a 403 or a 404 included — as an error the editor offers to
// retry.
const CREATED_STATUS_CODE = 201;

const documentCreateAction = async (
  payload: z.input<typeof documentCreateValidationSchema>,
): Promise<DocumentCreateActionResult> => {
  const request = documentCreateValidationSchema.safeParse(payload);

  if (!request.success) {
    return toRejectedPayloadFailure(payload);
  }

  const result = await requestApiWithSession(ApiPath.DOCUMENTS, {
    method: "POST",
    body: request.data,
  });

  if (result.status === "error") {
    return toDocumentSaveFailure(result.statusCode, result.message);
  }

  const response = toDocumentSaveResponse(result.data);

  // 201 when this request made the document, 200 when its draft id
  // already had one (ticket collaboration-debt/02).
  return response === null
    ? { status: "error", message: GENERIC_ERROR_MESSAGE }
    : {
        status: "success",
        data: response,
        created: result.statusCode === CREATED_STATUS_CODE,
      };
};

export { documentCreateAction };
