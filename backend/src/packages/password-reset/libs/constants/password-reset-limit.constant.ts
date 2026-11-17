const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

// The buckets of the reset routes (ADR-0024, decision 7): `limit` requests a
// `windowMs`, refilled evenly.
const PasswordResetLimit = {
  // A full bucket answers 429 with Retry-After.
  REQUEST_PER_CLIENT_ADDRESS: { limit: 10, windowMs: HOUR },
  // Empty: the same 202, nothing written, the earlier link kept.
  REQUEST_PER_EMAIL: { limit: 3, windowMs: HOUR },
  // Empty: the same 202 and no mail, so a flood cannot use SMTP; one warning
  // a window.
  REQUEST_PER_PROCESS: { limit: 1000, windowMs: HOUR },
  CONFIRM_PER_CLIENT_ADDRESS: { limit: 10, windowMs: MINUTE },
  // A signal, never a refusal: one warning a window.
  CONFIRM_PER_PROCESS: { limit: 600, windowMs: MINUTE },
} as const;

type PasswordResetLimits = Record<
  keyof typeof PasswordResetLimit,
  { limit: number; windowMs: number }
>;

export { PasswordResetLimit, type PasswordResetLimits };
