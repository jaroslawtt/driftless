// The key of the client-address buckets when Next forwarded none.
const UNKNOWN_CLIENT_ADDRESS = "unknown";

// The longest address kept as a key: an IPv6 address with a zone fits.
const CLIENT_ADDRESS_MAX_LENGTH = 64;

// Printable ASCII without spaces: what an IPv4 or IPv6 address can hold.
const CLIENT_ADDRESS_PATTERN = /^[!-~]+$/u;

// The client address the Next server forwarded in X-Driftless-Client-Address
// (ADR-0024, decisions 6 and 7), as a rate limiter key: trimmed and
// lower-cased; absent, empty, too long or with other characters it is
// "unknown", and such requests share one bucket. The value is the client's
// word unless a trusted proxy in front of Next sets X-Forwarded-For: an
// accepted limit of this deployment.
const getClientAddress = (header: string | undefined): string => {
  const value = header?.trim().toLowerCase() ?? "";

  if (
    value === "" ||
    value.length > CLIENT_ADDRESS_MAX_LENGTH ||
    !CLIENT_ADDRESS_PATTERN.test(value)
  ) {
    return UNKNOWN_CLIENT_ADDRESS;
  }

  return value;
};

export { getClientAddress, UNKNOWN_CLIENT_ADDRESS };
