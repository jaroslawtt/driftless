import { z } from "zod";

// What the backend answers to sign-up (and, from ticket 04, sign-in): the
// user and the session it opened. The Next server checks the answer against
// this schema before using it; the token goes into an httpOnly cookie there
// (ADR-0005), and server actions hand the browser their own client DTO.
const authSessionResponse = z.object({
  user: z.object({
    id: z.string(),
    email: z.string(),
    fullName: z.string(),
  }),
  session: z.object({
    token: z.string().min(1),
    // ISO 8601: JSON has no Date.
    expiresAt: z.iso.datetime(),
  }),
});

export { authSessionResponse };
