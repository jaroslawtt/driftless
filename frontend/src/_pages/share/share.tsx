import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { type FC } from "react";
import {
  ShareLinkInvitation,
  ShareLinkUnavailable,
} from "./libs/components/components";
import { getDocumentPath, getSharePath } from "~/libs/helpers/helpers";
import { joinShareLink } from "~/packages/documents/api/api";
import { shareLinkJoinAction } from "~/packages/documents/documents";

type Properties = {
  params: Promise<{ token: string }>;
};

// Sec-Fetch-Site values for a request this app itself started ("same-origin":
// the router's navigation back after sign-in) or the user did (a typed or
// pasted URL, a bookmark: "none"). Browsers set the header and scripts cannot.
const TRUSTED_FETCH_SITES = new Set(["none", "same-origin"]);

// `/share/<token>` (ADR-0008, decisions 2 and 3). The proxy lets only a
// visitor with a session cookie in. Joining — POST /share-links/:token/join,
// which makes the user a member — happens on the server only, and on this GET
// only when the request did not come from another site. The session cookie
// is SameSite=Lax, so it rides along on a top-level navigation from any site:
// joining then would let that site make a signed-in visitor a member of its
// document, and its owner would see the visitor's email in the member list.
// Such a visit, and one without the header, gets an invitation whose button
// joins through a server action instead. A working link redirects to the
// document; one that no longer works gets its own page; a session the
// backend rejects goes to sign-in and back to this link; any other failure
// goes to `app/error.tsx`.
const SharePage: FC<Properties> = async ({ params }) => {
  const { token } = await params;
  const fetchSite = (await headers()).get("sec-fetch-site");

  if (fetchSite === null || !TRUSTED_FETCH_SITES.has(fetchSite)) {
    return <ShareLinkInvitation join={shareLinkJoinAction.bind(null, token)} />;
  }

  const joined = await joinShareLink(token, getSharePath(token));

  if (joined !== null) {
    redirect(getDocumentPath(joined.documentId));
  }

  return <ShareLinkUnavailable />;
};

export { SharePage };
