import { z } from "zod";
import {
  UserValidationMessage,
  userNewPasswordValidationSchema,
} from "../../../users/users";

// POST /account/password (ADR-0024, decision 5): the current password, read
// only by length as sign-in reads it (an account made before the digit rule
// still changes it), and the new one by the sign-up rules.
const accountPasswordChange = z.strictObject({
  currentPassword: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
  newPassword: userNewPasswordValidationSchema,
});

export { accountPasswordChange };
