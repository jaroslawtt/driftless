import { type DocumentAccessValue } from "@shared/index";

// One websocket connection as the room registry and the protocols see it
// (ADR-0010, decision 2): who is connected, with which role, and how to
// send bytes or close. They never touch Bun's socket. `userName` is the
// user's full name, the name presence shows (decision 14);
// `sessionTokenHash` the SHA-256 of the session the ticket was issued for,
// by which a sign-out or an expired session closes it (decision 10);
// `accessReadAt` when the upgrade began reading its role (performance.now()): an
// access change after it, which the upgrade may have missed, closes the
// connection at join.
interface ICollaborationConnection {
  readonly accessReadAt: number;
  // The user's avatar version the ticket read, for presence (ADR-0024,
  // decision 10); absent or null, presence draws initials.
  readonly avatarVersion?: null | number;
  close(code: number, reason?: string): void;
  // The generation the connection's ticket was bound to (ADR-0017, decision
  // 6); null for a client of the transitional protocol, which is admitted
  // to whatever generation the document has.
  readonly generation?: null | string;
  readonly role: DocumentAccessValue;
  send(message: Uint8Array): void;
  readonly sessionTokenHash: string;
  readonly userId: string;
  readonly userName: string;
}

export { type ICollaborationConnection };
