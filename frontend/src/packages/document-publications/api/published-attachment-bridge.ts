import { AuthForwardedHeader } from "@shared/index";
import { z } from "zod";
import { getPublishedApiPath, isPublishedToken } from "../libs/helpers/helpers";
import { getFileResponse, json } from "~/libs/packages/file-bridge/file-bridge";

// What of the backend's picture answer reaches the guest, unchanged
// (ADR-0029, decisions 5 and 10): the type and the headers that keep it from
// running as a page, the cache rules, the validator of the 304 and the
// robots header. Nothing else (no Set-Cookie, no server banner).
const PUBLISHED_DOWNLOAD_HEADERS = [
  "content-type",
  "content-length",
  "content-disposition",
  "etag",
  "cache-control",
  "x-content-type-options",
  "content-security-policy",
  "x-robots-tag",
] as const;

const attachmentIdSchema = z.guid();

const NOT_FOUND_MESSAGE = "Page not found";

// Only the client's address goes to the backend (the key of its per-address
// limit), never the browser's cookie, Authorization or user agent.
const getAddressHeaders = (request: Request): Record<string, string> => {
  const address =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";

  return address === ""
    ? {}
    : { [AuthForwardedHeader.CLIENT_ADDRESS]: address };
};

/**
 * GET /api/published/<token>/attachments/<attachmentId> (ADR-0029, decision
 * 5): a picture of a published page, streamed from the backend's guest route.
 * No session: the handler reads no cookie and the backend gets no
 * Authorization. The token's shape and the attachment's UUID are checked
 * first, and a wrong one is the same 404 with no request to the backend. Only
 * `If-None-Match` and the client's address are sent; only
 * PUBLISHED_DOWNLOAD_HEADERS come back. A 404 and a 429 (with its
 * `Retry-After`) pass as they are, anything else is a 502 with a fixed text.
 * Nothing is logged, so the token reaches no log of this server.
 */
const getPublishedAttachmentResponse = async (
  request: Request,
  token: string,
  attachmentId: string,
): Promise<Response> => {
  if (
    !isPublishedToken(token) ||
    !attachmentIdSchema.safeParse(attachmentId).success
  ) {
    return json({ message: NOT_FOUND_MESSAGE }, 404);
  }

  return await getFileResponse(
    request,
    getPublishedApiPath(token, attachmentId),
    PUBLISHED_DOWNLOAD_HEADERS,
    { anonymousHeaders: getAddressHeaders(request) },
  );
};

export { getPublishedAttachmentResponse };
