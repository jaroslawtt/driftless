import { z } from "zod";

// The 200 of PUT /account/avatar (ADR-0024, decision 5): the new avatar's
// version, which the picture's address carries as `?v=`.
const accountAvatarResponse = z.strictObject({
  avatarVersion: z.number().int().positive(),
});

// A user's avatar version where an answer names one: a positive whole
// number, or null for a user with no avatar.
const avatarVersion = z.number().int().positive().nullable();

export { accountAvatarResponse, avatarVersion };
