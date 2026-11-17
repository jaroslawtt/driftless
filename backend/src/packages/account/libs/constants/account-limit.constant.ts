const MINUTE = 60 * 1000;

// The buckets of the account routes (ADR-0024, decision 7), per user:
// `limit` requests a `windowMs`, refilled evenly.
const AccountLimit = {
  // Writes that check the password (argon2id costs tens of milliseconds):
  // a password change; tickets 05 and 06 add the email change and deletion.
  PASSWORD: { limit: 5, windowMs: 15 * MINUTE },
  // One bucket for ending sessions and, from tickets 05 and 07, the name and
  // the avatar.
  PROFILE: { limit: 20, windowMs: 15 * MINUTE },
} as const;

type AccountLimits = Record<
  keyof typeof AccountLimit,
  { limit: number; windowMs: number }
>;

export { AccountLimit, type AccountLimits };
