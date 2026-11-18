import { type DocumentAccessValue } from "@shared/index";

// What the upgrade route hands to Bun with the connection (`ws.data`), all
// of it read from the ticket and the database before the upgrade (ADR-0010,
// decisions 2–4). `closeCode` is set when the connection is admitted only
// to be told why it cannot stay, a schema version mismatch: a refusal before
// the upgrade reaches the browser as a bare 1006.
type CollaborationConnectionData = {
  // When admit began reading the role (performance.now()): the registry closes the
  // connection at join if the user's access to the document changed after.
  accessReadAt: number;
  // The user's avatar version when the ticket was issued, for presence
  // (ADR-0024, decision 10); null without an avatar.
  avatarVersion: null | number;
  closeCode: null | number;
  documentId: string;
  // The generation the connection is bound to (ADR-0017, decision 6).
  generation: string;
  protocol: string;
  role: DocumentAccessValue;
  sessionTokenHash: string;
  userId: string;
  // The user's full name when the ticket was issued, for presence.
  userName: string;
};

export { type CollaborationConnectionData };
