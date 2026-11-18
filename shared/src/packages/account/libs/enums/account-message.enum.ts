const AccountMessage = {
  WRONG_PASSWORD: "The current password is incorrect",
  CURRENT_SESSION: "This is your current session. Use Sign out to end it.",
  SESSION_NOT_FOUND: "Session not found",
  // The session plugin's 401 text, for an account deleted while its request
  // ran (a second deletion at the same moment).
  AUTHENTICATION_REQUIRED: "Authentication required",
  INVALID_PASSWORD_PAYLOAD: "Invalid password payload",
  INVALID_PROFILE_PAYLOAD: "Invalid profile payload",
  INVALID_EMAIL_PAYLOAD: "Invalid email payload",
  SAME_EMAIL: "This is already the email of your account",
  INVALID_DELETE_PAYLOAD: "Invalid delete payload",
  EMAIL_MISMATCH: "This is not the email of your account",
  AVATAR_TOO_LARGE: "The picture is larger than 512 KB",
  INVALID_AVATAR: "The picture must be a PNG, JPEG or WebP image",
  AVATAR_DIMENSIONS: "The picture is larger than 1024 pixels on a side",
  AVATAR_LENGTH_REQUIRED: "The picture's length is required",
  AVATAR_BAD_LENGTH: "The picture's length does not match its body",
  AVATAR_NOT_FOUND: "Avatar not found",
  // A 429 of the account routes (ADR-0024, decision 7).
  RATE_LIMITED: "Too many attempts. Try again later.",
} as const;

export { AccountMessage };
