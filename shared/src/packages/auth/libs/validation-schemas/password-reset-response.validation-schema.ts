import { z } from "zod";
import { PasswordResetErrorCode } from "../enums/enums";

// The 202 of a reset request: one body for every address.
const passwordResetRequestResponse = z.strictObject({
  message: z.string(),
});

// The 400 of a reset confirmation.
const passwordResetError = z.object({
  code: z.enum(PasswordResetErrorCode),
  message: z.string(),
});

export { passwordResetError, passwordResetRequestResponse };
