import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { type FC } from "react";
import {
  SpaceInvitation,
  SpaceLinkUnavailable,
} from "./libs/components/components";
import { getSpaceInvitePath, getSpacePath } from "~/libs/helpers/helpers";
import { joinSpaceLink } from "~/packages/spaces/api/api";
import { spaceLinkJoinAction } from "~/packages/spaces/spaces";

type Properties = {
  params: Promise<{ token: string }>;
};

// Sec-Fetch-Site values for a request this app itself started ("same-origin":
// the router's navigation back after sign-in) or the user did (a typed or
// pasted URL, a bookmark: "none"). Browsers set the header; scripts cannot.
const TRUSTED_FETCH_SITES = new Set(["none", "same-origin"]);

// `/space-invite/<token>` (ADR-0020, decision 4, on the model of /share/<token>,
// ADR-0008). The proxy lets only a visitor with a session cookie in. Joining,
// POST /space-links/:token/join, which makes the user a member of the space,
// happens on the server only, and on this GET only when the request did not
// come from another site: the session cookie is SameSite=Lax and rides along
// on a top-level navigation from any site, which would let that site make a
// signed-in visitor a member of its space. Such a visit, and one without the
// header, gets an invitation whose button joins through a server action. A
// working link redirects to the space's screen; one that no longer works gets
// its own page (status 200); a rejected session goes to sign-in and back to
// this link; any other failure goes to `app/error.tsx`.
const SpaceInvitePage: FC<Properties> = async ({ params }) => {
  const { token } = await params;
  const fetchSite = (await headers()).get("sec-fetch-site");

  if (fetchSite === null || !TRUSTED_FETCH_SITES.has(fetchSite)) {
    return <SpaceInvitation join={spaceLinkJoinAction.bind(null, token)} />;
  }

  const joined = await joinSpaceLink(token, getSpaceInvitePath(token));

  if (joined !== null) {
    redirect(getSpacePath(joined.spaceId));
  }

  return <SpaceLinkUnavailable />;
};

export { SpaceInvitePage };
