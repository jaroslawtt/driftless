"use server";
import {
  ApiPath,
  AuthApiPath,
  authMeResponseValidationSchema,
  documentCreateValidationSchema,
} from "@shared/index";
import { z } from "zod";
import {
  toDocumentSaveFailure,
  toDocumentSaveResponse,
  toRejectedPayloadFailure,
} from "../helpers/helpers";
import {
  type DocumentCreateActionResult,
  type DocumentPlaceRefusal,
} from "../types/types";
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
//
// `expectedUserId` is the user the page was drawn for. The session cookie
// may belong to another user by now (signed out and in again in another
// tab while the draft stayed open), and POST /documents would make that
// user a document with the first one's text. So the action first asks GET
// /auth/me with the same cookie the POST carries — one request reads it
// once, so both go with one token — and answers session-changed, without
// the POST, when it names someone else (ticket offline-resilience/02). A
// check that fails (the backend down, a 500, an answer off the schema)
// answers not-sent: no POST left, so unlike an error after the POST the
// page knows this request created nothing.
//
// `spaceId` and `folderId` create the document in that space or folder
// (ADR-0020). The backend refuses a place that is not the caller's own any
// more (404: the space or folder was deleted while the draft was open) or a
// full space (409 `document-limit`), and such a refusal writes nothing. The
// draft's text must not be stuck behind it: the action sends the same draft
// once more without the place, and the document is created in no space, from
// where "Move to…" can still take it; the answer's `placeRefused` says why,
// and the editor tells the user.
const CREATED_STATUS_CODE = 201;

const PLACE_REFUSALS = new Map<null | number, DocumentPlaceRefusal>([
  [404, "place-unavailable"],
  [409, "space-full"],
]);

const expectedUserIdValidationSchema = z.string().min(1);

const documentCreateAction = async (
  payload: z.input<typeof documentCreateValidationSchema>,
  expectedUserId: string,
): Promise<DocumentCreateActionResult> => {
  const request = documentCreateValidationSchema.safeParse(payload);

  if (!request.success) {
    return toRejectedPayloadFailure(payload);
  }

  if (!expectedUserIdValidationSchema.safeParse(expectedUserId).success) {
    return { status: "invalid" };
  }

  const me = await requestApiWithSession(`${ApiPath.AUTH}${AuthApiPath.ME}`, {
    method: "GET",
  });
  const sessionUser =
    me.status === "error"
      ? null
      : authMeResponseValidationSchema.safeParse(me.data);

  if (sessionUser === null || !sessionUser.success) {
    return { status: "not-sent" };
  }

  if (sessionUser.data.user.id !== expectedUserId) {
    return { status: "session-changed" };
  }

  const { draftId, spaceId, state } = request.data;
  const placed = await requestApiWithSession(ApiPath.DOCUMENTS, {
    method: "POST",
    body: request.data,
  });
  const placeRefused =
    spaceId !== undefined && placed.status === "error"
      ? PLACE_REFUSALS.get(placed.statusCode)
      : undefined;
  const result =
    placeRefused !== undefined
      ? await requestApiWithSession(ApiPath.DOCUMENTS, {
          method: "POST",
          body: { state, ...(draftId === undefined ? {} : { draftId }) },
        })
      : placed;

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
        ...(placeRefused === undefined ? {} : { placeRefused }),
      };
};

export { documentCreateAction };
