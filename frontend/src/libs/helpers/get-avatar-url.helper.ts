import { ApiPath, UserApiPath } from "@shared/index";

// The browser's address of a user's avatar (ADR-0024, decision 9): the
// route handler that passes GET /users/:id/avatar on, with the version as
// `?v=`, so a new picture is a new address and an old one is never shown
// from the browser's memory of the page.
const getAvatarUrl = (userId: string, avatarVersion: number): string => {
  return `/api${ApiPath.USERS}${UserApiPath.AVATAR.replace(
    ":id",
    encodeURIComponent(userId),
  )}?v=${String(avatarVersion)}`;
};

export { getAvatarUrl };
