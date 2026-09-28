import { getSafeNextPath } from "./get-safe-next-path.helper";

const ROOT_PATH = "/";

// `path` with the return path in `?next=`, for the links and redirects that
// lead to sign-in, sign-up and /session-expired. `next` goes through
// getSafeNextPath: an unsafe or missing one is dropped, and so is the root,
// where sign-in leads anyway.
const getPathWithNext = (path: string, next: unknown): string => {
  const safeNext = getSafeNextPath(next);

  if (safeNext === null || safeNext === ROOT_PATH) {
    return path;
  }

  const query = new URLSearchParams({ next: safeNext });

  return `${path}?${query.toString()}`;
};

export { getPathWithNext };
