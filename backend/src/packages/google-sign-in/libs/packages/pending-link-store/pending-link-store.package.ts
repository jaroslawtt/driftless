import { PendingLinkRule } from "../../constants/constants";
import { type Token } from "~/libs/packages/token/token";

// What a pending link remembers (ADR-0026, decision 9): nothing but the
// Google subject, the address Google gave, whose account it is meant for and
// what kind of flow made it. A `sign-in` link carries the id of the account
// found by the address, a `settings` one the id of the signed-in caller.
type PendingLink =
  | { accountId: string; email: string; kind: "sign-in"; subject: string }
  | { email: string; kind: "settings"; subject: string; userId: string };

type Constructor = {
  lifetime?: number;
  max?: number;
  now?: () => number;
  token: Pick<Token, "generate" | "hash">;
};

type Stored = { expiresAt: number; link: PendingLink };

// Pending Google links in the memory of this process (ADR-0026, decision 9),
// modelled on CollaborationTicketStore: the key is the SHA-256 of the token,
// so a heap dump holds no usable one; an entry lives ten minutes and is used
// once. There is one entry per `(kind, subject)` (a new one pushes out the
// older), and `max` in all, the oldest going first. A restart loses them: the
// person signs in with Google again.
class PendingLinkStore {
  private readonly entries = new Map<string, Stored>();

  private readonly lifetime: number;

  private readonly max: number;

  private readonly now: () => number;

  private readonly token: Constructor["token"];

  public constructor({
    lifetime = PendingLinkRule.LIFETIME_MS,
    max = PendingLinkRule.MAX,
    now = Date.now,
    token,
  }: Constructor) {
    this.lifetime = lifetime;
    this.max = max;
    this.now = now;
    this.token = token;
  }

  // Stores the link and answers its token, which leaves the process once.
  public issue(link: PendingLink): string {
    const now = this.now();

    // Entries are in issue order, which with one lifetime is expiry order.
    for (const [key, stored] of this.entries) {
      if (stored.expiresAt > now) {
        break;
      }

      this.entries.delete(key);
    }

    for (const [key, stored] of this.entries) {
      if (
        stored.link.kind === link.kind &&
        stored.link.subject === link.subject
      ) {
        this.entries.delete(key);
      }
    }

    while (this.entries.size >= this.max) {
      const [oldest] = this.entries.keys();

      if (oldest === undefined) {
        break;
      }

      this.entries.delete(oldest);
    }

    const token = this.token.generate();

    this.entries.set(this.token.hash(token), {
      expiresAt: now + this.lifetime,
      link,
    });

    return token;
  }

  // The link of a live token, which stays; null for an unknown, used or
  // expired one.
  public peek(token: string): null | PendingLink {
    const stored = this.entries.get(this.token.hash(token));

    return stored === undefined || stored.expiresAt <= this.now()
      ? null
      : stored.link;
  }

  // The link of a live token, which is gone after this; null as `peek`.
  public take(token: string): null | PendingLink {
    const key = this.token.hash(token);
    const stored = this.entries.get(key);

    if (stored === undefined) {
      return null;
    }

    this.entries.delete(key);

    return stored.expiresAt <= this.now() ? null : stored.link;
  }
}

export { PendingLinkStore };
export type { PendingLink };
