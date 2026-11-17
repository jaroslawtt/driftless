import { z } from "zod";
import {
  UserValidationMessage,
  userEmailValidationSchema,
  userFullNameValidationSchema,
} from "../../../users/users";

// PATCH /account/profile (ADR-0024, decision 5): the name by the sign-up
// rules (trimmed, 2-100 characters, no control characters).
const accountProfileUpdate = z.strictObject({
  fullName: userFullNameValidationSchema,
});

// POST /account/email (ADR-0024, decision 5): the new address by the sign-up
// rules and the current password, read only by length as sign-in reads it.
const accountEmailChange = z.strictObject({
  email: userEmailValidationSchema,
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

// The 200 of both: the account as it is now, in the shape GET /auth/me
// answers it. Never the password hash.
const accountUserResponse = z.strictObject({
  user: z.strictObject({
    id: z.string(),
    email: z.string(),
    fullName: z.string(),
  }),
});

export { accountEmailChange, accountProfileUpdate, accountUserResponse };
