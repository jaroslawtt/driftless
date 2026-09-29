"use server";
import { documentUpdateValidationSchema } from "@shared/index";
import { z } from "zod";
import {
  getDocumentApiPath,
  toDocumentSaveFailure,
  toDocumentSaveResponse,
  toRejectedPayloadFailure,
} from "../helpers/helpers";
import { type DocumentUpdateActionResult } from "../types/types";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

// The backend's ids are UUIDs; anything else cannot name a document.
const documentIdSchema = z.guid();

// Saves the whole document over the version the editor started from:
// PATCH /documents/:id (ADR-0007, decision 3). A 409 — someone else,
// another tab or another person with edit access (ADR-0008), saved first —
// comes back as its own result, so the editor stops saving instead of
// overwriting their text. The stored version the 409 carries is not
// passed on: there is no merge, the way forward is a reload. The id and
// the payload come from the browser and are checked before anything is
// sent; the answer is checked before it is passed on. A 401 redirects to
// /session-expired inside requestApiWithSession. A 403 or a 404 — the right
// to edit is gone (the owner made the user a viewer, removed them or
// deleted the document; ADR-0008) — comes back as forbidden, and a 413 or
// a 422 as their own results too (toDocumentSaveFailure).
const documentUpdateAction = async (
  id: string,
  payload: z.input<typeof documentUpdateValidationSchema>,
): Promise<DocumentUpdateActionResult> => {
  const documentId = documentIdSchema.safeParse(id);
  const request = documentUpdateValidationSchema.safeParse(payload);

  if (!documentId.success) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  if (!request.success) {
    return toRejectedPayloadFailure(payload.content);
  }

  const result = await requestApiWithSession(
    getDocumentApiPath(documentId.data),
    { method: "PATCH", body: request.data },
  );

  if (result.status === "error") {
    if (result.statusCode === HTTP_CONFLICT) {
      return { status: "conflict" };
    }

    if (
      result.statusCode === HTTP_FORBIDDEN ||
      result.statusCode === HTTP_NOT_FOUND
    ) {
      return { status: "forbidden" };
    }

    return toDocumentSaveFailure(result.statusCode, result.message);
  }

  const response = toDocumentSaveResponse(result.data);

  return response === null
    ? { status: "error", message: GENERIC_ERROR_MESSAGE }
    : { status: "success", data: response };
};

export { documentUpdateAction };
