"use server";
import {
  collaborationTicketRequestValidationSchema,
  collaborationTicketResponseValidationSchema,
} from "@shared/index";
import { z } from "zod";
import { getDocumentCollaborationTicketApiPath } from "../helpers/helpers";
import {
  type CollaborationTicketActionResult,
  type CollaborationTicketAfterLeavingActionResult,
} from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  type ApiResponse,
  GENERIC_ERROR_MESSAGE,
  getCollaborationUrl,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import {
  requestApiWithSession,
  requestApiWithSessionOrUnauthorized,
} from "~/libs/packages/session/session";

const HTTP_NOT_FOUND = 404;

// The backend's ids are UUIDs; anything else cannot name a document.
const documentIdSchema = z.guid();

// A single-use ticket to the document's collaboration room (ADR-0010,
// decision 3), taken before every websocket attempt: the session token
// stays in the httpOnly cookie, the browser gets only the ticket, the
// endpoint from COLLABORATION_URL, the caller's role and the id of the user
// the session behind the cookie belongs to. The id and the
// schema version come from the browser and are checked before anything is
// sent; the answer is checked against the shared schema, and its
// `expiresAt` stays here. A 404 — no access, or no such document — comes
// back as not-found, and every other failure as an error the caller may
// retry. `request` decides what no session and a 401 do.
const requestCollaborationTicket = async <
  TUnauthorized extends { status: "unauthorized" },
>(
  id: unknown,
  schemaVersion: unknown,
  request: (
    path: string,
    options: RequestApiOptions,
    next: string,
  ) => Promise<ApiResponse | TUnauthorized>,
): Promise<CollaborationTicketActionResult | TUnauthorized> => {
  const documentId = documentIdSchema.safeParse(id);
  const parsedRequest = collaborationTicketRequestValidationSchema.safeParse({
    schemaVersion,
  });
  const url = getCollaborationUrl();

  if (!documentId.success || !parsedRequest.success || url === null) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  const result = await request(
    getDocumentCollaborationTicketApiPath(documentId.data),
    { method: "POST", body: parsedRequest.data },
    getDocumentPath(documentId.data),
  );

  if (result.status === "unauthorized") {
    return result;
  }

  if (result.status === "error") {
    return result.statusCode === HTTP_NOT_FOUND
      ? { status: "not-found" }
      : { status: "error", message: result.message };
  }

  const response = collaborationTicketResponseValidationSchema.safeParse(
    result.data,
  );

  return response.success
    ? {
        status: "success",
        data: {
          ticket: response.data.ticket,
          url,
          access: response.data.access,
          userId: response.data.userId,
        },
      }
    : { status: "error", message: GENERIC_ERROR_MESSAGE };
};

// The page's ticket: a 401 redirects to /session-expired with the
// document's page in `?next=` (inside requestApiWithSession), no session
// cookie to sign-in.
const collaborationTicketAction = async (
  id: unknown,
  schemaVersion: unknown,
): Promise<CollaborationTicketActionResult> => {
  return await requestCollaborationTicket<never>(
    id,
    schemaVersion,
    requestApiWithSession,
  );
};

// The ticket of the connection that sends a left page's last changes
// (sendAfterLeaving): the user is on another page by then, and a redirect
// from a server action would move that page, with the left document in
// `?next=`. No session and a 401 come back as unauthorized instead.
const collaborationTicketAfterLeavingAction = async (
  id: unknown,
  schemaVersion: unknown,
): Promise<CollaborationTicketAfterLeavingActionResult> => {
  return await requestCollaborationTicket(
    id,
    schemaVersion,
    requestApiWithSessionOrUnauthorized,
  );
};

export { collaborationTicketAction, collaborationTicketAfterLeavingAction };
