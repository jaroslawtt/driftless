import { type LocalCopyCollection } from "./local-copy-collection.type";
import { type LocalCopyDocumentKey } from "./local-copy-document-key.type";
import { type LocalCopyDraft } from "./local-copy-draft.type";
import { type LocalCopyRevision } from "./local-copy-revision.type";
import { type LocalCopy } from "./local-copy.type";

type LocalCopyWriter = {
  // Takes over the records read when the page opened, whose changes the
  // page has applied to its Y.Doc (`applied`): its own record holds them
  // from now on. The records it could not apply (`rejected`: bytes Yjs
  // cannot read) are deleted, each while it is as read. A restored draft
  // passes the draft's fields its record holds from now on.
  adopt: (copies: {
    applied: readonly LocalCopy[];
    rejected: readonly LocalCopy[];
    draft?: LocalCopyDraft;
  }) => void;
  // Writes one update of the Y.Doc (null: the known client ids may have
  // changed) into the page's record. Without a record yet, the record is
  // made from the whole Y.Doc CREATE_DELAY later, unless the room
  // acknowledges everything first (remove).
  save: (update: null | Uint8Array) => void;
  // Makes the record now if one is waiting for CREATE_DELAY: the
  // connection dropped, or the page is left.
  createNow: () => void;
  // A new document's draft (ADR-0014, decision 5): the fields its record
  // holds from now on, written at once — the record is made now if there
  // is none. Resolves once the write queued so far is done: POST
  // /documents waits for it, so the record says its create may have
  // reached the backend before it can.
  setDraft: (draft: LocalCopyDraft) => Promise<void>;
  // The draft is a document now: its record moves under `documentKey` in
  // one transaction, and the writer writes there from now on.
  moveTo: (documentKey: LocalCopyDocumentKey) => void;
  // Holds the records read when the page opened without applying them (a
  // viewer's page, a document in Trash, a copy of another schema version,
  // the 404 page; ADR-0014, decision 6): the page has a copy to offer as
  // "Save as a copy" or to discard, and writes nothing.
  keep: (copies: readonly LocalCopy[]) => void;
  // The records "Save as a copy" is built from, read from the store once
  // every write queued so far is done: the page's own record and those it
  // read or holds, each only while it is as read (a live tab that wrote to
  // one since keeps it). None left: the page no longer has a copy (another
  // tab took the records over), and says so (onStateChange). The store did
  // not answer: unavailable, and the page keeps what it holds.
  collect: () => Promise<LocalCopyCollection>;
  // The room has acknowledged everything: the page's record and those it
  // took over go.
  remove: () => void;
  // The user drops the changes, or saved them as a copy: the page's record
  // goes, and so does each of `records` (by default those the page read or
  // holds) while its revision is as given; then nothing more is written.
  // Resolves once they are done.
  discard: (records?: readonly LocalCopyRevision[]) => Promise<void>;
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
  // over, and writes it again (the page's changes are still unconfirmed);
  // and that its user signed out (ADR-0014, decision 7), and then deletes
  // its record and those it holds and writes nothing more.
  attach: () => void;
  detach: () => void;
};

export { type LocalCopyWriter };
