import { AppRoute } from "~/libs/enums/enums";

// The URL of a share link's page: AppRoute.SHARE with its `:token` filled
// in. The token is encoded, so it always stays a single path segment.
const getSharePath = (token: string): string => {
  return AppRoute.SHARE.replace(":token", encodeURIComponent(token));
};

export { getSharePath };
