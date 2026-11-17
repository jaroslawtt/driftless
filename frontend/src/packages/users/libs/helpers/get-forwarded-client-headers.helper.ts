import { AuthForwardedHeader } from "@shared/index";
import { headers } from "next/headers";

// The backend keeps no more of a user agent than this (ADR-0024, decision 6).
const USER_AGENT_MAX_LENGTH = 512;

// What the backend should know of the browser's request, which it never sees:
// the client address and the user agent (ADR-0024, decision 6), as its own
// headers. The address is the first one of X-Forwarded-For, which Next sets
// from the socket when no proxy did; it is the key of the backend's rate
// limiters and nothing more (decision 7). Read the way
// `_pages/share/share.tsx` reads Sec-Fetch-Site. A header the request lacks
// is left out, and the backend uses its own default.
const getForwardedClientHeaders = async (): Promise<Record<string, string>> => {
  const incoming = await headers();
  const address = incoming.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const userAgent =
    incoming.get("user-agent")?.trim().slice(0, USER_AGENT_MAX_LENGTH) ?? "";

  return {
    ...(address === ""
      ? {}
      : { [AuthForwardedHeader.CLIENT_ADDRESS]: address }),
    ...(userAgent === ""
      ? {}
      : { [AuthForwardedHeader.USER_AGENT]: userAgent }),
  };
};

export { getForwardedClientHeaders };
