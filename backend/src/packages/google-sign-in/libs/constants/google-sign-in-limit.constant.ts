const MINUTE = 60 * 1000;

// The buckets of the Google routes that sign-in does not already have
// (ADR-0026, decision 7). The sign-in ones are `SignInLimit`, shared with the
// password route.
const GoogleSignInLimit = {
  // POST /auth/google/authorization per client address: it protects the
  // discovery request, not the database.
  AUTHORIZATION_PER_CLIENT_ADDRESS: { limit: 60, windowMs: MINUTE },
} as const;

export { GoogleSignInLimit };
