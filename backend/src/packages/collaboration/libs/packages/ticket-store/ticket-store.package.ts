import { type CollaborationTicketGrant } from "../../types/types";
import { type Token } from "~/libs/packages/token/token";

type Constructor = {
  // Milliseconds a ticket stays valid after it is issued.
  lifetime: number;
  now?: () => number;
  token: Pick<Token, "generate" | "hash">;
};

type StoredTicket = {
  expiresAt: number;
  grant: CollaborationTicketGrant;
};

// Single-use passes to the websocket endpoint (ADR-0010, decision 3), kept
// in the process's memory: one process serves every room. A ticket is 32
// random bytes from the token package; only its SHA-256 is a key here, so a
// heap dump does not hold a usable ticket. A ticket is gone once redeemed
// or expired, whichever comes first.
class CollaborationTicketStore {
  private readonly lifetime: number;

  private readonly now: () => number;

  private readonly tickets = new Map<string, StoredTicket>();

  private readonly token: Constructor["token"];

  public constructor({ lifetime, now = Date.now, token }: Constructor) {
    this.lifetime = lifetime;
    this.now = now;
    this.token = token;
  }

  public issue(grant: CollaborationTicketGrant): {
    expiresAt: Date;
    ticket: string;
  } {
    const now = this.now();

    // Tickets never redeemed would pile up: each issue drops the expired.
    for (const [key, stored] of this.tickets) {
      if (stored.expiresAt <= now) {
        this.tickets.delete(key);
      }
    }

    const ticket = this.token.generate();
    const expiresAt = now + this.lifetime;

    this.tickets.set(this.token.hash(ticket), { expiresAt, grant });

    return { expiresAt: new Date(expiresAt), ticket };
  }

  // The grant of a valid ticket, which stops being valid here; null for an
  // unknown, used or expired one.
  public redeem(ticket: string): CollaborationTicketGrant | null {
    const key = this.token.hash(ticket);
    const stored = this.tickets.get(key);

    this.tickets.delete(key);

    if (stored === undefined || stored.expiresAt <= this.now()) {
      return null;
    }

    return stored.grant;
  }
}

export { CollaborationTicketStore };
