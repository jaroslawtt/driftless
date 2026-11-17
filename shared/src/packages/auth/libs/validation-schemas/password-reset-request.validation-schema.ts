import { z } from "zod";
import { userEmailValidationSchema } from "../../../users/users";

// POST /auth/password-reset/request (ADR-0024, decision 5).
const passwordResetRequest = z.strictObject({
  email: userEmailValidationSchema,
});

export { passwordResetRequest };
