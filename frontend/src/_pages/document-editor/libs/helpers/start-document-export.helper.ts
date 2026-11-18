import { type DocumentExportFormatValue } from "@shared/index";
import { getDocumentExportUrl } from "~/libs/helpers/helpers";

type StartDocumentExportResult =
  | { status: "started" }
  | { status: "error"; message: string };

const NOT_REACHED_MESSAGE = "Couldn't reach the server. Try again.";
const SESSION_MESSAGE = "Your session has ended. Sign in again.";
const FALLBACK_MESSAGE = "The document couldn't be exported. Try again.";

// The refusal's reason: the `message` of the bridge's or the backend's small
// JSON body, or a fixed text when there is none (a 502 page, an empty body).
const readMessage = async (response: Response): Promise<string> => {
  try {
    const body: unknown = await response.json();

    if (
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string" &&
      body.message !== ""
    ) {
      return body.message;
    }
  } catch {
    // Not JSON: the fixed text below.
  }

  return FALLBACK_MESSAGE;
};

// Starts a document's file export (ADR-0025, decision 8). A navigation to the
// route would show a refusal (409, 429) as a bare JSON page or a failed
// download, so the same address is asked first with `preflight=1`: the
// checks run, nothing is spent, and 204 means the download will start. Then
// a link to the address without it is clicked: the browser saves the stream
// without leaving the page. A refusal comes back as its reason.
const startDocumentExport = async (
  id: string,
  format: DocumentExportFormatValue,
): Promise<StartDocumentExportResult> => {
  let response: Response;

  try {
    response = await fetch(getDocumentExportUrl(id, format, true), {
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    return { status: "error", message: NOT_REACHED_MESSAGE };
  }

  if (response.status === 401) {
    return { status: "error", message: SESSION_MESSAGE };
  }

  if (response.status !== 204) {
    return { status: "error", message: await readMessage(response) };
  }

  const link = document.createElement("a");

  link.href = getDocumentExportUrl(id, format);
  link.download = "";
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();

  return { status: "started" };
};

export { startDocumentExport, type StartDocumentExportResult };
