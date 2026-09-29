import { z } from "zod";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  GENERIC_ERROR_MESSAGE,
  type RequestApiOptions,
} from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";
import { type ActionResult } from "~/libs/types/types";

// The backend's ids are UUIDs, users' and documents' alike; anything else
// cannot name one.
const idSchema = z.guid();

type Request<T> = {
  // The document the call is about: it goes into the path, and its page
  // is where a rejected session returns after sign-in.
  documentId: unknown;
  // The member the call is about, on a member route.
  userId?: unknown;
  getPath: (documentId: string, userId: string) => string;
  options: RequestApiOptions;
  // What the answer must be, and the part of it the browser gets.
  response: z.ZodType<T>;
};

/**
 * One call of the Share dialog to an owner's sharing route (ADR-0008), for
 * the server actions around it. The ids come from the browser and are
 * checked before anything is sent; the answer is checked against the
 * shared schema before it is passed on. A 401 redirects to
 * /session-expired with the document's page in `?next=` (inside
 * requestApiWithSession). Any other failure — 403 for a member, 404 for a
 * document, link or member that is gone, the backend down — comes back as
 * the backend's `{ message }` or the generic one, so the dialog can show it.
 */
const requestDocumentSharing = async <T>({
  documentId,
  userId,
  getPath,
  options,
  response,
}: Request<T>): Promise<ActionResult<T>> => {
  const id = idSchema.safeParse(documentId);
  const member = userId === undefined ? null : idSchema.safeParse(userId);

  if (!id.success || member?.success === false) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  const result = await requestApiWithSession(
    getPath(id.data, member?.data ?? ""),
    options,
    getDocumentPath(id.data),
  );

  if (result.status === "error") {
    return { status: "error", message: result.message };
  }

  const data = response.safeParse(result.data);

  return data.success
    ? { status: "success", data: data.data }
    : { status: "error", message: GENERIC_ERROR_MESSAGE };
};

export { requestDocumentSharing };
