// The provider could not be reached, timed out, answered with something that
// is no OIDC response, or refused our client: nothing the person did wrong.
// The route answers 502 `google-unavailable` (ADR-0026, decision 5).
class OidcUnavailableError extends Error {
  // The `code` of the library's ClientError, never a message.
  public readonly reason: string;

  public constructor(reason: string, options?: { cause?: unknown }) {
    super("OIDC provider unavailable", options);
    this.name = "OidcUnavailableError";
    this.reason = reason;
  }
}

// The code, the ID token or its claims were refused: signature, issuer,
// audience, nonce, expiry, algorithm or a missing field. The route answers
// 401 `google-rejected` and says nothing more.
class OidcRejectedError extends Error {
  public readonly reason: string;

  public constructor(reason: string, options?: { cause?: unknown }) {
    super("OIDC token rejected", options);
    this.name = "OidcRejectedError";
    this.reason = reason;
  }
}

// A valid token whose `email_verified` is not `true`: 422 `email-unverified`.
class OidcEmailUnverifiedError extends Error {
  public constructor() {
    super("OIDC email is not verified");
    this.name = "OidcEmailUnverifiedError";
  }
}

export { OidcEmailUnverifiedError, OidcRejectedError, OidcUnavailableError };
