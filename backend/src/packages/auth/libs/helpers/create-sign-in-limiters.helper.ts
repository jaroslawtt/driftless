import { SignInLimit, type SignInLimits } from "../constants/constants";
import {
  ProcessRateLimiter,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";

// The sign-in buckets of ADR-0024, decision 7. Sign-in by password and
// Google's routes share one set on purpose (ADR-0026, decision 7): a password
// is guessed on both and the budget of attempts is one.
type SignInLimiters = {
  byAddress: RateLimiter;
  byEmail: RateLimiter;
  process: ProcessRateLimiter;
};

const createSignInLimiters = ({
  limits = SignInLimit,
  now = Date.now,
}: {
  limits?: SignInLimits;
  now?: () => number;
} = {}): SignInLimiters => {
  return {
    byAddress: new RateLimiter({ ...limits.PER_CLIENT_ADDRESS, now }),
    byEmail: new RateLimiter({ ...limits.PER_EMAIL, now }),
    process: new ProcessRateLimiter({
      ...limits.PER_PROCESS,
      label: "sign-in: the process limit is reached",
      now,
    }),
  };
};

export { createSignInLimiters, type SignInLimiters };
