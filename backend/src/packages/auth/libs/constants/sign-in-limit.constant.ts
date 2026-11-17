const MINUTE = 60 * 1000;

// The buckets of sign-in (ADR-0024, decision 7): `limit` requests a
// `windowMs`, refilled evenly. Fewer than a reset's would lock the owner out
// after a few typos; the reset's 3 an hour per email would.
const SignInLimit = {
  PER_CLIENT_ADDRESS: { limit: 20, windowMs: 15 * MINUTE },
  PER_EMAIL: { limit: 10, windowMs: 15 * MINUTE },
  // A signal, never a refusal: an empty bucket writes one warning a window,
  // so one script rotating its address cannot lock everyone out.
  PER_PROCESS: { limit: 3000, windowMs: 60 * MINUTE },
} as const;

type SignInLimits = Record<
  keyof typeof SignInLimit,
  { limit: number; windowMs: number }
>;

export { SignInLimit, type SignInLimits };
