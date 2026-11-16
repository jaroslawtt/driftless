"use server";
import { redirect } from "next/navigation";
import { joinSpaceLink } from "../../api/api";
import { type SpaceLinkJoinActionState } from "../types/types";
import { getSpaceInvitePath, getSpacePath } from "~/libs/helpers/helpers";

// The shape the backend's token.generate() gives: 32 bytes in base64url,
// 43 characters. The backend checks it too; here it keeps anything else from
// reaching the request.
const SPACE_LINK_TOKEN_PATTERN = /^[\w-]{43}$/;

/**
 * "Open space" on the space invitation: the join for a visitor who came to
 * /space-invite/<token> from another site (the page does not join on such a
 * GET). A POST server action, so Next checks the request's Origin. The token
 * is bound on the server but travels through the browser, so it is checked
 * here. A token of the wrong shape and a 404 both give "unavailable"; a join
 * redirects to the space; a 401 redirects to /session-expired with the link
 * in `?next=`; other failures throw.
 */
const spaceLinkJoinAction = async (
  token: unknown,
  _state: SpaceLinkJoinActionState,
): Promise<SpaceLinkJoinActionState> => {
  if (typeof token !== "string" || !SPACE_LINK_TOKEN_PATTERN.test(token)) {
    return { status: "unavailable" };
  }

  const joined = await joinSpaceLink(token, getSpaceInvitePath(token));

  if (joined === null) {
    return { status: "unavailable" };
  }

  redirect(getSpacePath(joined.spaceId));
};

export { spaceLinkJoinAction };
