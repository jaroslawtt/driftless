const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

const SessionRule = {
  // ADR-0005, decision 4: a session lives 30 days from sign-up or sign-in.
  LIFETIME_IN_MILLISECONDS: 30 * DAY_IN_MILLISECONDS,
} as const;

export { SessionRule };
