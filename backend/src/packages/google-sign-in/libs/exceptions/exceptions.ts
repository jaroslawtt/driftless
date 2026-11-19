// The address Google gave belongs to an account with no Google identity: the
// person may link it with the account's password. The controller answers 409
// `link-required` with the token (ADR-0026, decision 5).
class LinkRequiredError extends Error {
  public readonly email: string;

  public readonly linkToken: string;

  public constructor({
    email,
    linkToken,
  }: {
    email: string;
    linkToken: string;
  }) {
    super("Link required");
    this.name = "LinkRequiredError";
    this.email = email;
    this.linkToken = linkToken;
  }
}

// The account the address belongs to already has a Google identity (another
// subject): a password would not help. 409 `already-linked`.
class AlreadyLinkedError extends Error {
  public constructor() {
    super("Already linked");
    this.name = "AlreadyLinkedError";
  }
}

// This Google subject is already linked to another account; the repository
// raises it for a unique violation of the identity table.
class IdentityTakenError extends Error {
  public constructor(options?: { cause?: unknown }) {
    super("Identity taken", options);
    this.name = "IdentityTakenError";
  }
}

// The pending link of POST /auth/google/link is unknown, expired, used or of
// another kind: 404 `link-expired`.
class LinkExpiredError extends Error {
  public constructor() {
    super("Link expired");
    this.name = "LinkExpiredError";
  }
}

// The account of the pending link is gone, or its address is no longer the
// one the link was made for: 409 `account-changed`.
class AccountChangedError extends Error {
  public constructor() {
    super("Account changed");
    this.name = "AccountChangedError";
  }
}

class NotLinkedError extends Error {
  public constructor() {
    super("Not linked");
    this.name = "NotLinkedError";
  }
}

export {
  AccountChangedError,
  AlreadyLinkedError,
  IdentityTakenError,
  LinkExpiredError,
  LinkRequiredError,
  NotLinkedError,
};
