import { type z } from "zod";
import { type accountPasswordChange } from "../validation-schemas/account-password-change.validation-schema";
import {
  type accountSession,
  type accountSessionsResponse,
  type accountSessionsRevokeOthersResponse,
} from "../validation-schemas/account-session.validation-schema";

type AccountPasswordChangeRequestDto = z.infer<typeof accountPasswordChange>;
type AccountSessionDto = z.infer<typeof accountSession>;
type AccountSessionsResponseDto = z.infer<typeof accountSessionsResponse>;
type AccountSessionsRevokeOthersResponseDto = z.infer<
  typeof accountSessionsRevokeOthersResponse
>;

export {
  type AccountPasswordChangeRequestDto,
  type AccountSessionDto,
  type AccountSessionsResponseDto,
  type AccountSessionsRevokeOthersResponseDto,
};
