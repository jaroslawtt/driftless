import { AppRoute } from "~/libs/enums/enums";

// The URL of a space link's page: AppRoute.SPACE_INVITE with its `:token`
// filled in. The token is encoded, so it always stays a single path segment.
const getSpaceInvitePath = (token: string): string => {
  return AppRoute.SPACE_INVITE.replace(":token", encodeURIComponent(token));
};

export { getSpaceInvitePath };
