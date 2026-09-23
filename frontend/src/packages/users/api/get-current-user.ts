import {
  ApiPath,
  AuthApiPath,
  type AuthMeResponseDto,
  authMeResponseValidationSchema,
} from "@shared/index";
import { cache } from "react";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import { requestApiWithSession } from "~/libs/packages/session/session";

// The signed-in user, from GET /auth/me. For server components only. Without
// a session cookie, or with one the backend rejects, requestApiWithSession
// redirects before this returns. Any other failure — backend unreachable, an
// answer that does not match the shared schema — throws to the nearest error
// boundary. cache() dedupes the call within one request.
const getCurrentUser = cache(async (): Promise<AuthMeResponseDto["user"]> => {
  const result = await requestApiWithSession(
    `${ApiPath.AUTH}${AuthApiPath.ME}`,
    { method: "GET" },
  );

  if (result.status === "error") {
    throw new Error(result.message);
  }

  const response = authMeResponseValidationSchema.safeParse(result.data);

  if (!response.success) {
    throw new Error(GENERIC_ERROR_MESSAGE);
  }

  return response.data.user;
});

export { getCurrentUser };
