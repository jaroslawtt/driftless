import { AccountErrorCode, AccountMessage } from "@shared/index";

const MESSAGES = {
  "bad-length": AccountMessage.AVATAR_BAD_LENGTH,
  "length-required": AccountMessage.AVATAR_LENGTH_REQUIRED,
  "not-found": AccountMessage.AVATAR_NOT_FOUND,
  [AccountErrorCode.AVATAR_DIMENSIONS]: AccountMessage.AVATAR_DIMENSIONS,
  [AccountErrorCode.AVATAR_TOO_LARGE]: AccountMessage.AVATAR_TOO_LARGE,
  [AccountErrorCode.INVALID_AVATAR]: AccountMessage.INVALID_AVATAR,
} as const;

type UserAvatarErrorCode = keyof typeof MESSAGES;

// A refusal of an avatar upload or read (ADR-0024, decision 9). The coded
// ones (413 and 422) carry an AccountErrorCode the client may read; the rest
// (400, 411, 404) answer with a message only.
class UserAvatarError extends Error {
  public readonly code: UserAvatarErrorCode;

  public constructor(code: UserAvatarErrorCode) {
    super(MESSAGES[code]);
    this.name = "UserAvatarError";
    this.code = code;
  }
}

export { UserAvatarError, type UserAvatarErrorCode };
