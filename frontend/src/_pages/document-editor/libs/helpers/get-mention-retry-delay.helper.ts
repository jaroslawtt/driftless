import { COMMENT_MENTION_RULE } from "../constants/constants";

// How long to wait after a 429 of `mentionable`: the seconds of its
// `Retry-After`, at least 100 ms and at most `RETRY_MAX_MS`; a missing
// header waits the default.
const getMentionRetryDelay = (
  retryAfterSeconds: number | undefined,
): number => {
  if (retryAfterSeconds === undefined) {
    return COMMENT_MENTION_RULE.RETRY_DEFAULT_MS;
  }

  return Math.min(
    Math.max(retryAfterSeconds * 1000, 100),
    COMMENT_MENTION_RULE.RETRY_MAX_MS,
  );
};

export { getMentionRetryDelay };
