import { type CollaborationTicketGrant } from "../../types/types";
import { type Token } from "~/libs/packages/token/token";

type Constructor = {
  // Milliseconds a ticket stays valid after it is issued.
  lifetime: number;
  // Live tickets one user may hold: one more drops that user's oldest.
  maxPerUser: number;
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
// heap dump does not hold a usable ticket. A ticket is gone once redeemed,
// expired or pushed out by its user's newer ones, whichever comes first.
class CollaborationTicketStore {
  private readonly lifetime: number;

  private readonly maxPerUser: number;

  private readonly now: () => number;

  // In issue order, which with one lifetime for all is expiry order too.
  private readonly tickets = new Map<string, StoredTicket>();

  // Each user's live ticket keys, oldest first.
  private readonly userTickets = new Map<string, string[]>();

  private readonly token: Constructor["token"];

  public constructor({
    lifetime,
    maxPerUser,
    now = Date.now,
    token,
  }: Constructor) {
    this.lifetime = lifetime;
    this.maxPerUser = maxPerUser;
    this.now = now;
    this.token = token;
  }

  public issue(grant: CollaborationTicketGrant): {
    expiresAt: Date;
    ticket: string;
  } {
    const now = this.now();

    // Tickets never redeemed would pile up: each issue drops the expired
    // ones, which are all at the start of the map.
    for (const [key, stored] of this.tickets) {
      if (stored.expiresAt > now) {
        break;
      }

      this.remove(key, stored);
    }

    // remove() replaces the user's list, so it is read again each time.
    for (
      let keys = this.userTickets.get(grant.userId) ?? [];
      keys.length >= this.maxPerUser;
      keys = this.userTickets.get(grant.userId) ?? []
    ) {
      const [oldest = "", ...rest] = keys;
      const stored = this.tickets.get(oldest);

      if (stored === undefined) {
        this.userTickets.set(grant.userId, rest);
      } else {
        this.remove(oldest, stored);
      }
    }

    const ticket = this.token.generate();
    const key = this.token.hash(ticket);
    const expiresAt = now + this.lifetime;

    this.tickets.set(key, { expiresAt, grant });
    this.userTickets.set(grant.userId, [
      ...(this.userTickets.get(grant.userId) ?? []),
      key,
    ]);

    return { expiresAt: new Date(expiresAt), ticket };
  }

  // The grant of a valid ticket, which stops being valid here; null for an
  // unknown, used or expired one.
  public redeem(ticket: string): CollaborationTicketGrant | null {
    const key = this.token.hash(ticket);
    const stored = this.tickets.get(key);

    if (stored === undefined) {
      return null;
    }

    this.remove(key, stored);

    return stored.expiresAt <= this.now() ? null : stored.grant;
  }

  private remove(key: string, stored: StoredTicket): void {
    this.tickets.delete(key);

    const keys = (this.userTickets.get(stored.grant.userId) ?? []).filter(
      (other) => other !== key,
    );

    if (keys.length > 0) {
      this.userTickets.set(stored.grant.userId, keys);
    } else {
      this.userTickets.delete(stored.grant.userId);
    }
  }
}

export { CollaborationTicketStore };
