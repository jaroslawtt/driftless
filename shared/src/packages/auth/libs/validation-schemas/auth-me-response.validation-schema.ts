import { z } from "zod";
import { avatarVersion } from "../../../account/libs/validation-schemas/account-avatar.validation-schema";
import { authSessionResponse } from "./auth-session-response.validation-schema";

// What the backend answers to GET /auth/me: the user of the session the
// request carried, in the shape sign-up and sign-in return it — never the
// password hash, never the session token.
const authMeResponse = z.object({
  user: authSessionResponse.shape.user.extend({
    // The version of the user's own avatar, null without one (ADR-0024,
    // decision 9). Optional, as `session`: either side may be deployed
    // first; a missing one reads as no avatar.
    avatarVersion: avatarVersion.optional(),
  }),
  // The session's expiry, never its token (ADR-0023, decision 5). Optional:
  // a frontend deployed before the backend must still read the answer, and
  // the other way round.
  session: z.object({ expiresAt: z.iso.datetime() }).optional(),
});

export { authMeResponse };
