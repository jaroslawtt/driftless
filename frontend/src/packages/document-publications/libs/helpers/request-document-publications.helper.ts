import {
  AccountApiPath,
  ApiPath,
  DocumentPublicationApiPath,
} from "@shared/index";
import { z } from "zod";
import {
  type DocumentPublicationsActionResult,
  type DocumentPublicationsFailure,
} from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The backend's ids are UUIDs; anything else cannot name a document.
const idSchema = z.guid();

const SETTINGS_PATH = "/settings";

const FAILURE_BY_STATUS_CODE: Partial<
  Record<number, DocumentPublicationsFailure>
> = {
  403: "forbidden",
  404: "not-found",
  413: "invalid",
  422: "invalid",
  429: "rate-limited",
};

type Request<T> = {
  // The document the call is about; `null` for the account's list.
  documentId: string | null;
  options: RequestApiOptions;
  // What the answer must be; `null` for a 204.
  response: z.ZodType<T>;
};

/**
 * One call of a web-publishing route (ADR-0029) for the server actions
 * around it. The document id comes from the browser and is checked before
 * anything is sent, the answer against the shared schema before it is passed
 * on. A 401 redirects to /session-expired with the page of the call in
 * `?next=` (inside requestApiWithSession). Any other failure comes back with
 * a reason the dialog reacts to and the backend's `{ message }` (or the
 * generic one); a call that never reached the backend is `unreachable`.
 */
const requestDocumentPublications = async <T>({
  documentId,
  options,
  response,
}: Request<T>): Promise<DocumentPublicationsActionResult<T>> => {
  const id = documentId === null ? null : idSchema.safeParse(documentId);

  if (id?.success === false) {
    return {
      status: "error",
      reason: "invalid",
      message: GENERIC_ERROR_MESSAGE,
    };
  }

  const path =
    id === null
      ? `${ApiPath.ACCOUNT}${AccountApiPath.PUBLICATIONS}`
      : `${ApiPath.DOCUMENTS}${DocumentPublicationApiPath.$ID_PUBLICATION.replace(
          ":id",
          encodeURIComponent(id.data),
        )}`;

  const result = await requestApiWithSession(
    path,
    options,
    id === null ? SETTINGS_PATH : getDocumentPath(id.data),
  );

  if (result.status === "error") {
    return {
      status: "error",
      reason:
        result.statusCode === null
          ? "unreachable"
          : (FAILURE_BY_STATUS_CODE[result.statusCode] ?? "error"),
      message: result.message,
    };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : {
        status: "error",
        reason: "error",
        message: GENERIC_ERROR_MESSAGE,
      };
};

export { requestDocumentPublications };
