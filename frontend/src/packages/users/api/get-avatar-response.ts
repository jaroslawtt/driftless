import { ApiPath, UserApiPath } from "@shared/index";
import { z } from "zod";
import { getFileResponse, json } from "~/libs/packages/file-bridge/file-bridge";

// What of the backend's answer reaches the browser, unchanged (ADR-0024,
// decision 9): the type, the length, the validator of the 304, the cache
// rules and the headers that keep the picture from running as a page.
const AVATAR_HEADERS = [
  "content-type",
  "content-length",
  "etag",
  "cache-control",
  "x-content-type-options",
  "content-security-policy",
] as const;

const idSchema = z.guid();

/**
 * GET /api/users/<userId>/avatar (ADR-0024, decision 9): a user's avatar,
 * streamed from GET /users/:id/avatar with the session cookie turned into a
 * Bearer header, as an attachment's file is. The address carries `?v=` (the
 * avatar's version), which the backend does not need: it names a new address
 * for each picture. A 404 (no avatar, or not one the user may see) passes
 * on, and the page draws initials. The path is outside `proxy.ts`'s matcher:
 * this handler checks the session itself.
 */
const getAvatarResponse = async (
  request: Request,
  userId: string,
): Promise<Response> => {
  const id = idSchema.safeParse(userId);

  if (!id.success) {
    return json({ message: "Avatar not found" }, 404);
  }

  return await getFileResponse(
    request,
    `${ApiPath.USERS}${UserApiPath.AVATAR.replace(":id", id.data)}`,
    AVATAR_HEADERS,
  );
};

export { getAvatarResponse };
