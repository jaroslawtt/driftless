import { type z } from "zod";
import { type passwordResetConfirm } from "../validation-schemas/password-reset-confirm.validation-schema";
import { type passwordResetRequest } from "../validation-schemas/password-reset-request.validation-schema";
import { type passwordResetRequestResponse } from "../validation-schemas/password-reset-response.validation-schema";

type PasswordResetRequestDto = z.infer<typeof passwordResetRequest>;
type PasswordResetConfirmRequestDto = z.infer<typeof passwordResetConfirm>;
type PasswordResetRequestResponseDto = z.infer<
  typeof passwordResetRequestResponse
>;

export {
  type PasswordResetConfirmRequestDto,
  type PasswordResetRequestDto,
  type PasswordResetRequestResponseDto,
};
