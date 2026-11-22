import { AppRoute } from "~/libs/enums/enums";

// The guest address of a published page, /p/<token>, with the token as one
// path segment (ADR-0029). Absolute links add the page's origin to it.
const getPublishedPagePath = (token: string): string => {
  return AppRoute.PUBLISHED.replace(":token", encodeURIComponent(token));
};

export { getPublishedPagePath };
