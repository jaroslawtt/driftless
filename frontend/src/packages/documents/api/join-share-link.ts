import {
  ApiPath,
  type ShareLinkJoinResponseDto,
  shareLinkJoinResponseValidationSchema,
  ShareLinksApiPath,
} from "@shared/index";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const HTTP_NOT_FOUND = 404;

// Opens a share link for the signed-in user, POST /share-links/:token/join
// (ADR-0008, decision 3): the user becomes a member of the document, or keeps
// the higher of the two roles, and gets its id back. For server components
// only; it changes data, so it is not cache()d. null when the backend answers
// 404: the token is unknown or the link was turned off. `returnPath` is the
// page's own path: without a session cookie, or with one the backend
// rejects, requestApiWithSession redirects to sign-in with it in `?next=`, so
// sign-in comes back to the link. Any other failure throws to
// `app/error.tsx`, with the backend's message — never the token.
const joinShareLink = async (
  token: string,
  returnPath: string,
): Promise<null | ShareLinkJoinResponseDto> => {
  const path = `${ApiPath.SHARE_LINKS}${ShareLinksApiPath.$TOKEN_JOIN.replace(
    ":token",
    encodeURIComponent(token),
  )}`;
  const result = await requestApiWithSession(
    path,
    { method: "POST" },
    returnPath,
  );

  if (result.status === "error") {
    if (result.statusCode === HTTP_NOT_FOUND) {
      return null;
    }

    throw new Error(result.message);
  }

  const response = shareLinkJoinResponseValidationSchema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data;
};

export { joinShareLink };
