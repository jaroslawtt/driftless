import { z } from "zod";
import { authSessionResponse } from "./auth-session-response.validation-schema";

// What the backend answers to GET /auth/me: the user of the session the
// request carried, in the shape sign-up and sign-in return it — never the
// password hash, never the session token.
const authMeResponse = z.object({
  user: authSessionResponse.shape.user,
});

export { authMeResponse };
