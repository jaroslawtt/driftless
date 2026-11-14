import { type Token } from "~/libs/packages/token/token";

// What a restore token was issued for (ADR-0017, decision 5, step 1).
type RestoreBinding = {
  // Content changes the room had accepted, and the room it was
  // (null: no room), when the current state was shown.
  acceptedChanges: number;
  documentId: string;
  generation: string;
  instanceId: null | string;
  // `documents.version` of the stored row the preview was read from.
  rowVersion: number;
  userId: string;
};

type Constructor = {
  // Milliseconds a token stays valid.
  lifetime: number;
  // Live tokens one user may hold for one document: a newer one drops the
  // oldest.
  maxPerUserDocument?: number;
  now?: () => number;
  token: Pick<Token, "generate" | "hash">;
};

type Stored = { binding: RestoreBinding; expiresAt: number };

// Opaque, expiring restore tokens, in this process's memory only: after a
// restart every token is invalid (ADR-0017, decision 5). Only the SHA-256
// of a token is a key, so a heap dump holds no usable token.
class RestoreTokenStore {
  private readonly lifetime: number;

  private readonly maxPerUserDocument: number;

  private readonly now: () => number;

  private readonly token: Constructor["token"];

  // In issue order, which with one lifetime is expiry order.
  private readonly tokens = new Map<string, Stored>();

  public constructor({
    lifetime,
    maxPerUserDocument = 5,
    now = Date.now,
    token,
  }: Constructor) {
    this.lifetime = lifetime;
    this.maxPerUserDocument = maxPerUserDocument;
    this.now = now;
    this.token = token;
  }

  public issue(binding: RestoreBinding): { expiresAt: Date; token: string } {
    const now = this.now();

    for (const [key, stored] of this.tokens) {
      if (stored.expiresAt > now) break;
      this.tokens.delete(key);
    }

    const own = [...this.tokens].filter(
      ([, { binding: other }]) =>
        other.documentId === binding.documentId &&
        other.userId === binding.userId,
    );

    for (const [key] of own.slice(
      0,
      own.length - this.maxPerUserDocument + 1,
    )) {
      this.tokens.delete(key);
    }

    const value = this.token.generate();
    const expiresAt = now + this.lifetime;

    this.tokens.set(this.token.hash(value), { binding, expiresAt });

    return { expiresAt: new Date(expiresAt), token: value };
  }

  // The binding of a live token, which stays valid until consumed.
  public find(value: string): RestoreBinding | null {
    const key = this.token.hash(value);
    const stored = this.tokens.get(key);

    if (stored === undefined) return null;
    if (stored.expiresAt <= this.now()) {
      this.tokens.delete(key);
      return null;
    }

    return stored.binding;
  }

  public consume(value: string): void {
    this.tokens.delete(this.token.hash(value));
  }
}

export { type RestoreBinding, RestoreTokenStore };
