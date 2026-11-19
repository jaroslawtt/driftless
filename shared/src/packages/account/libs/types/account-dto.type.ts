import { type z } from "zod";
import { type accountAvatarResponse } from "../validation-schemas/account-avatar.validation-schema";
import {
  type accountDelete,
  type accountDeletionSummary,
} from "../validation-schemas/account-deletion.validation-schema";
import {
  type accountGoogleDisconnectRequest,
  type accountGoogleLinkRequest,
  type accountGoogleLinkResponse,
  type accountGooglePendingRequest,
  type accountGooglePendingResponse,
  type accountGoogleResponse,
  type accountPasswordSetupResponse,
} from "../validation-schemas/account-google.validation-schema";
import { type accountPasswordChange } from "../validation-schemas/account-password-change.validation-schema";
import {
  type accountEmailChange,
  type accountProfileUpdate,
  type accountUserResponse,
} from "../validation-schemas/account-profile.validation-schema";
import {
  type accountSession,
  type accountSessionsResponse,
  type accountSessionsRevokeOthersResponse,
} from "../validation-schemas/account-session.validation-schema";

type AccountGoogleDisconnectRequestDto = z.infer<
  typeof accountGoogleDisconnectRequest
>;
type AccountGoogleLinkRequestDto = z.infer<typeof accountGoogleLinkRequest>;
type AccountGoogleLinkResponseDto = z.infer<typeof accountGoogleLinkResponse>;
type AccountGooglePendingRequestDto = z.infer<
  typeof accountGooglePendingRequest
>;
type AccountGooglePendingResponseDto = z.infer<
  typeof accountGooglePendingResponse
>;
type AccountGoogleResponseDto = z.infer<typeof accountGoogleResponse>;
type AccountPasswordSetupResponseDto = z.infer<
  typeof accountPasswordSetupResponse
>;
type AccountAvatarResponseDto = z.infer<typeof accountAvatarResponse>;
type AccountDeleteRequestDto = z.infer<typeof accountDelete>;
type AccountDeletionSummaryResponseDto = z.infer<typeof accountDeletionSummary>;
type AccountEmailChangeRequestDto = z.infer<typeof accountEmailChange>;
type AccountProfileUpdateRequestDto = z.infer<typeof accountProfileUpdate>;
type AccountUserResponseDto = z.infer<typeof accountUserResponse>;
type AccountPasswordChangeRequestDto = z.infer<typeof accountPasswordChange>;
type AccountSessionDto = z.infer<typeof accountSession>;
type AccountSessionsResponseDto = z.infer<typeof accountSessionsResponse>;
type AccountSessionsRevokeOthersResponseDto = z.infer<
  typeof accountSessionsRevokeOthersResponse
>;

export {
  type AccountAvatarResponseDto,
  type AccountGoogleDisconnectRequestDto,
  type AccountGoogleLinkRequestDto,
  type AccountGoogleLinkResponseDto,
  type AccountGooglePendingRequestDto,
  type AccountGooglePendingResponseDto,
  type AccountGoogleResponseDto,
  type AccountPasswordSetupResponseDto,
  type AccountDeleteRequestDto,
  type AccountDeletionSummaryResponseDto,
  type AccountEmailChangeRequestDto,
  type AccountPasswordChangeRequestDto,
  type AccountProfileUpdateRequestDto,
  type AccountSessionDto,
  type AccountSessionsResponseDto,
  type AccountSessionsRevokeOthersResponseDto,
  type AccountUserResponseDto,
};
