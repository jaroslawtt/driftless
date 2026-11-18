import { ATTACHMENT_NAME_HEADER, AttachmentsApiPath } from "@shared/index";
import { z } from "zod";
import { getAttachmentsApiPath } from "../libs/helpers/helpers";
import {
  getFailureResponse,
  getFileResponse,
  json,
  NO_STORE,
  passOnRefusal,
  unauthorized,
} from "~/libs/packages/file-bridge/file-bridge";
import { requestApiStreamWithSession } from "~/libs/packages/session/session";

// How long the bridge waits for the backend's answer to a whole upload (the
// backend answers after the last byte, 25 MiB over a slow link).
const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

// What of the backend's file answer reaches the browser, unchanged
// (ADR-0022, decision 7): the type and the headers that keep it from running
// as a page, the cache rules and the validator of the 304.
const DOWNLOAD_HEADERS = [
  "content-type",
  "content-length",
  "content-disposition",
  "etag",
  "cache-control",
  "x-content-type-options",
  "content-security-policy",
] as const;

const idSchema = z.guid();

/**
 * POST /api/documents/<documentId>/attachments (ADR-0022, decision 2): the
 * browser's upload, streamed to POST /documents/:id/attachments with the
 * session cookie turned into a Bearer header. `request.body` goes on as a
 * stream (`duplex: "half"`), never read here; only `Content-Length` and the
 * name header are copied, so the browser's `Cookie` and everything else stay
 * behind. The backend checks the length against the bytes it counts, so a
 * body cut anywhere on the way is refused, not saved. A client that leaves
 * aborts the backend request through `request.signal`. The path is outside
 * `proxy.ts`'s matcher: the proxy would clone and cut the body at 10 MB.
 */
const postAttachmentResponse = async (
  request: Request,
  documentId: string,
): Promise<Response> => {
  const id = idSchema.safeParse(documentId);

  if (!id.success) {
    return json({ message: "Document not found" }, 404);
  }

  const headers = new Headers();
  const length = request.headers.get("content-length");
  const name = request.headers.get(ATTACHMENT_NAME_HEADER);

  if (length !== null) {
    headers.set("content-length", length);
  }

  if (name !== null) {
    headers.set(ATTACHMENT_NAME_HEADER, name);
  }

  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);

  let upstream: Response | { status: "unauthorized" };

  try {
    upstream = await requestApiStreamWithSession(
      getAttachmentsApiPath(AttachmentsApiPath.ROOT, id.data),
      {
        method: "POST",
        headers,
        body: request.body,
        duplex: "half",
        signal: AbortSignal.any([request.signal, timeout]),
      },
    );
  } catch {
    return getFailureResponse(request, timeout.aborted);
  }

  if (!(upstream instanceof Response)) {
    return unauthorized();
  }

  const response = upstream;

  if (response.status === 201) {
    const text = await response.text().catch(() => "");

    return new Response(text, {
      status: 201,
      headers: { "Content-Type": "application/json", ...NO_STORE },
    });
  }

  return await passOnRefusal(response);
};

/**
 * GET /api/documents/<documentId>/attachments/<attachmentId> (ADR-0022,
 * decisions 2 and 7): the file, streamed from the backend. The backend's
 * answer reaches the browser with its body unread and its security headers
 * unchanged (`DOWNLOAD_HEADERS`), a 304 included: the browser's
 * `If-None-Match` goes to the backend, which answers it only after the access
 * check. A refusal keeps its status and JSON body. A client that leaves
 * cancels the backend request; a backend that dies mid-body ends the
 * client's response.
 */
const getAttachmentResponse = async (
  request: Request,
  documentId: string,
  attachmentId: string,
): Promise<Response> => {
  const document = idSchema.safeParse(documentId);
  const attachment = idSchema.safeParse(attachmentId);

  if (!document.success || !attachment.success) {
    return json({ message: "Attachment not found" }, 404);
  }

  return await getFileResponse(
    request,
    getAttachmentsApiPath(
      AttachmentsApiPath.$ATTACHMENT_ID,
      document.data,
      attachment.data,
    ),
    DOWNLOAD_HEADERS,
  );
};

export { getAttachmentResponse, postAttachmentResponse };
