import { type LocalCopy } from "./local-copy.type";

type LocalCopyWriter = {
  // Takes over the records read when the page opened, whose changes the
  // page has applied to its Y.Doc (`applied`): its own record holds them
  // from now on. The records it could not apply (`rejected`: bytes Yjs
  // cannot read) are deleted, each while it is as read.
  adopt: (copies: {
    applied: readonly LocalCopy[];
    rejected: readonly LocalCopy[];
  }) => void;
  // Writes one update of the Y.Doc (null: the known client ids may have
  // changed) into the page's record. Without a record yet, the record is
  // made from the whole Y.Doc CREATE_DELAY later, unless the room
  // acknowledges everything first (remove).
  save: (update: null | Uint8Array) => void;
  // Makes the record now if one is waiting for CREATE_DELAY: the
  // connection dropped, or the page is left.
  createNow: () => void;
  // The room has acknowledged everything: the page's record and those it
  // took over go.
  remove: () => void;
  // The user drops the changes: the same deletions, then nothing more is
  // written. Resolves once they are done.
  discard: () => Promise<void>;
  // The browser's session now belongs to another user, whose page this is
  // not (ADR-0014, «Уточнение 2026-10-27»): what the page wrote before goes
  // into the record (a record waiting for CREATE_DELAY is made, buffered
  // updates are written), then nothing more is written or deleted.
  close: () => void;
  hasCopy: () => boolean;
  // Every update so far is committed to the store: closing the tab loses
  // nothing.
  isWritten: () => boolean;
  // While attached, the writer hears that another page took its record
  // over, and writes it again (the page's changes are still unconfirmed).
  attach: () => void;
  detach: () => void;
};

export { type LocalCopyWriter };
