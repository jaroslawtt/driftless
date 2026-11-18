import { z } from "zod";
import {
  getDocumentExportApiPath,
  getDocumentsExportApiPath,
} from "../libs/helpers/helpers";
import {
  getFileResponse,
  json,
  unauthorized,
} from "~/libs/packages/file-bridge/file-bridge";
import { hasSession } from "~/libs/packages/session/session";

// What of the backend's export answer reaches the browser (ADR-0025,
// decision 8): the type and name of the file, how it must be treated and the
// cache rule. No `ETag`: an export is never cached.
const EXPORT_HEADERS = [
  "content-type",
  "content-length",
  "content-disposition",
  "cache-control",
  "x-content-type-options",
  "content-security-policy",
] as const;

// Sec-Fetch-Site of a request the app's own page made ("same-origin": a
// link or `fetch` of the editor) or the user did ("none": a typed address, a
// bookmark). Browsers set the header and scripts cannot, so a navigation from
// another site never passes.
const TRUSTED_FETCH_SITES: ReadonlySet<string> = new Set([
  "none",
  "same-origin",
]);

const idSchema = z.guid();

// The checks every export request passes before the backend is asked, in the
// ADR's order: no session is the handler's own 401 (no redirect, the cookie
// kept), then a request that did not come from this app or the user
// (`Sec-Fetch-Site`, a missing header too) is a 403 and never reaches the
// backend. `null` when both pass.
const refuseBeforeBackend = async (
  request: Request,
): Promise<null | Response> => {
  if (!(await hasSession())) {
    return unauthorized();
  }

  const fetchSite = request.headers.get("sec-fetch-site");

  if (fetchSite === null || !TRUSTED_FETCH_SITES.has(fetchSite)) {
    return json({ message: "This request can't be made from here." }, 403);
  }

  return null;
};

/**
 * GET /api/documents/<documentId>/export?format=markdown|html[&preflight=1]
 * (ADR-0025, decisions 7, 8 and 16): the document as a file or a zip,
 * streamed from the backend through the shared file bridge; with
 * `preflight=1` a 204 with no body once every check has passed. The order
 * of refusals is the ADR's: no session is the handler's own 401 (no
 * redirect, the cookie kept), then a request that did not come from this
 * app or the user (`Sec-Fetch-Site`, a missing header too) is a 403 and
 * never reaches the backend, then a malformed id is a 404; the rest (404,
 * 409, 422, 429) is the backend's, with its status and `{ code?, message }`.
 * The query goes to the backend as it is: the backend's schema decides what
 * is valid.
 */
const getDocumentExportResponse = async (
  request: Request,
  documentId: string,
): Promise<Response> => {
  const refusal = await refuseBeforeBackend(request);

  if (refusal !== null) {
    return refusal;
  }

  const id = idSchema.safeParse(documentId);

  if (!id.success) {
    return json({ message: "Document not found" }, 404);
  }

  return await getFileResponse(
    request,
    `${getDocumentExportApiPath(id.data)}${new URL(request.url).search}`,
    EXPORT_HEADERS,
  );
};

/**
 * GET /api/documents/export?scope=selection|space|account&format=…[&ids=…
 * &space=…][&preflight=1] (ADR-0025, decisions 6 to 8): a set of documents as
 * one zip, streamed from the backend; with `preflight=1` a 204 once every
 * check has passed. The same refusals as one document's route (401, 403); the
 * rest (404, 409, 422, 429, 503, the last with its `Retry-After`) is the
 * backend's, with its status and `{ code?, message }`. The client leaving
 * aborts the backend request (`request.signal`), which gives the running
 * export's place back. `Retry-After`, `code` and the body pass as they are.
 */
const getDocumentsExportResponse = async (
  request: Request,
): Promise<Response> => {
  const refusal = await refuseBeforeBackend(request);

  if (refusal !== null) {
    return refusal;
  }

  return await getFileResponse(
    request,
    `${getDocumentsExportApiPath()}${new URL(request.url).search}`,
    EXPORT_HEADERS,
  );
};

export { getDocumentExportResponse, getDocumentsExportResponse };
