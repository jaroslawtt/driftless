"use server";
import { redirect } from "next/navigation";
import { joinShareLink } from "../../api/api";
import { type ShareLinkJoinActionState } from "../types/types";
import { getDocumentPath, getSharePath } from "~/libs/helpers/helpers";

// The shape the backend's token.generate() gives: 32 bytes in base64url,
// 43 characters. The backend checks it too; here it keeps anything else
// from reaching the request at all.
const SHARE_LINK_TOKEN_PATTERN = /^[\w-]{43}$/;

/**
 * "Open document" on the share link invitation — the join for a visitor who
 * came to /share/<token> from another site (the page does not join on such a
 * GET, see `_pages/share/`). A POST server action, so Next checks that the
 * request's Origin matches the Host before it runs: another site cannot
 * submit it. The token is bound on the server, but bound arguments travel
 * through the browser, so it is checked here. A token of the wrong shape and
 * a 404 (unknown or turned-off link) both give "unavailable"; a join redirects
 * to the document; a 401 redirects to /session-expired with the link in
 * `?next=` (joinShareLink); other failures throw.
 */
const shareLinkJoinAction = async (
  token: unknown,
  _state: ShareLinkJoinActionState,
): Promise<ShareLinkJoinActionState> => {
  if (typeof token !== "string" || !SHARE_LINK_TOKEN_PATTERN.test(token)) {
    return { status: "unavailable" };
  }

  const joined = await joinShareLink(token, getSharePath(token));

  if (joined === null) {
    return { status: "unavailable" };
  }

  redirect(getDocumentPath(joined.documentId));
};

export { shareLinkJoinAction };
