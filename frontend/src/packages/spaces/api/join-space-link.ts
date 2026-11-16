import {
  ApiPath,
  type SpaceLinkJoinResponseDto,
  spaceLinkJoinValidationSchema,
  SpaceLinksApiPath,
} from "@shared/index";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

const HTTP_NOT_FOUND = 404;

// Opens a space link for the signed-in user, POST /space-links/:token/join
// (ADR-0020, decision 4): the user becomes a member of the space, or keeps
// the higher role, and gets its id back. For server components and actions
// only; it changes data, so it is not cache()d. null when the backend answers
// 404: the token is unknown or the link was turned off. `returnPath` is the
// page's own path: a rejected session redirects to sign-in with it in
// `?next=`. Any other failure throws to `app/error.tsx` with the backend's
// message, never the token.
const joinSpaceLink = async (
  token: string,
  returnPath: string,
): Promise<null | SpaceLinkJoinResponseDto> => {
  const path = `${ApiPath.SPACE_LINKS}${SpaceLinksApiPath.$TOKEN_JOIN.replace(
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

  const response = spaceLinkJoinValidationSchema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data;
};

export { joinSpaceLink };
