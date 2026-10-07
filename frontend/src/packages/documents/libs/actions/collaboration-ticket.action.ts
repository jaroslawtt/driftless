"use server";
import {
  collaborationTicketRequestValidationSchema,
  collaborationTicketResponseValidationSchema,
} from "@shared/index";
import { z } from "zod";
import { getDocumentCollaborationTicketApiPath } from "../helpers/helpers";
import { type CollaborationTicketActionResult } from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  getCollaborationUrl,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const HTTP_NOT_FOUND = 404;

// The backend's ids are UUIDs; anything else cannot name a document.
const documentIdSchema = z.guid();

// A single-use ticket to the document's collaboration room (ADR-0010,
// decision 3), taken before every websocket attempt: the session token
// stays in the httpOnly cookie, the browser gets only the ticket, the
// endpoint from COLLABORATION_URL and the caller's role. The id and the
// schema version come from the browser and are checked before anything is
// sent; the answer is checked against the shared schema, and its
// `expiresAt` stays here. A 401 redirects to /session-expired with the
// document's page in `?next=` (inside requestApiWithSession); a 404 — no
// access, or no such document — comes back as not-found, and every other
// failure as an error the caller may retry.
const collaborationTicketAction = async (
  id: unknown,
  schemaVersion: unknown,
): Promise<CollaborationTicketActionResult> => {
  const documentId = documentIdSchema.safeParse(id);
  const request = collaborationTicketRequestValidationSchema.safeParse({
    schemaVersion,
  });
  const url = getCollaborationUrl();

  if (!documentId.success || !request.success || url === null) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  const result = await requestApiWithSession(
    getDocumentCollaborationTicketApiPath(documentId.data),
    { method: "POST", body: request.data },
    getDocumentPath(documentId.data),
  );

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
        },
      }
    : { status: "error", message: GENERIC_ERROR_MESSAGE };
};

export { collaborationTicketAction };
