// What the Next server's actions of sign-in, sign-up and password reset
// forward of the browser's request (ADR-0024, decision 6): the backend sees
// only the Next server. The address is the key of the rate limiters
// (decision 7) and is never stored; the user agent is a hint, never proof.
const AuthForwardedHeader = {
  CLIENT_ADDRESS: "X-Driftless-Client-Address",
  USER_AGENT: "X-Driftless-User-Agent",
} as const;

export { AuthForwardedHeader };
