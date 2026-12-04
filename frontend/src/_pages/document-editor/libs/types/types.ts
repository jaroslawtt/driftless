import {
  type DocumentPublicationDto,
  type DocumentSpaceDto,
} from "@shared/index";
import {
  type BLOCK_TYPES,
  type DOCUMENT_INSERT_ITEMS,
  type DOCUMENT_TEMPLATES,
} from "../constants/constants";

// One entry of the editor sidebar's "Recent" list: a document from
// GET /documents, its page, and when it was last edited ("5 minutes ago").
type EditorRecentDocument = {
  id: string;
  href: string;
  title: string;
  editedLabel: string;
  // The document's owner, which the page keeps with the offline snapshot of
  // a shared document (ADR-0023); GET /documents/:id does not carry it.
  owner?: { email: string; fullName: string };
};
// Read off the static data, so the data stays the one place to edit.
type BlockType = (typeof BLOCK_TYPES)[number]["value"];
type DocumentTemplate = (typeof DOCUMENT_TEMPLATES)[number];
// One entry of the "/" and Insert menus.
type DocumentInsertItem = (typeof DOCUMENT_INSERT_ITEMS)[number];

// Where creating the new document stands (POST /documents, ADR-0010,
// decision 6). idle: nothing to send — no change yet, or the document
// exists; saving: the request is out; error: it failed and may pass on the
// next try; too-large (413) and invalid (422): the backend refused the
// document as it is, so the same request fails again until the text
// changes.
// session-changed: the session cookie is another user's than the page's,
// and the draft is not created (ticket offline-resilience/02). signed-out:
// the page's user signed out in this browser, which deleted the draft's
// local copy; nothing more is created or written (ticket
// offline-resilience/04). waiting: there is no network, so nothing is sent;
// the draft's copy is marked pendingCreate and the create goes out when the
// network returns (ADR-0023, decision 9; ticket offline-first/06).
type DraftSaveStatus =
  | "error"
  | "idle"
  | "invalid"
  | "saving"
  | "session-changed"
  | "signed-out"
  | "too-large"
  | "waiting";

// Where "Save as a copy" of a page's local copy stands (ADR-0014, decision
// 6): idle until pressed; saving while the copy is read, checked and
// created; error when the create could not be read (the network, a lost
// answer): the same button tries again with the same draft id; refused
// when the copy cannot be a document (the local check, a 413 or a 422):
// only Discard changes is left; session-changed when the browser's session
// is another user's now, whose document the copy must not become.
type DocumentCopyStatus =
  | "error"
  | "idle"
  | "refused"
  | "saving"
  | "session-changed";

// What the page knows of a stored document beyond its Y.Doc, kept with the
// offline snapshot (ADR-0023, decision 2): as GET /documents/:id read it,
// plus the owner, which that answer lacks. `owner` is null when the page
// does not know it (a shared document that is not among the recent ones).
type OfflineDocumentInfo = {
  title: string;
  owner: { email: string; fullName: string } | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: null | string;
  space: DocumentSpaceDto | null;
};

// What a page opened from an offline snapshot starts from (ADR-0023,
// decisions 1 and 6): the snapshot's Y.Doc state, the generation it belongs to
// and the client ids of the room it saw, so the return of the network does
// not meet "reloaded elsewhere".
type OfflineOnlyDocument = {
  state: Uint8Array;
  generation: null | string;
  knownClientIds: readonly number[];
};

// A document the backend has: its id and its version, which counts the
// writes of its room.
type StoredDocument = {
  id: string;
  version: number;
};

// Why a collaborative document stopped syncing for good (ADR-0010,
// decisions 8 and 9): a close code the server ends the connection with, the
// editor's content check (contentError), a ticket refused with 404, or a
// room rebuilt from the stored JSON while this tab was away
// (reloaded-elsewhere: sending this tab's Y.Doc to it would double the
// text), or a role change the page did not redraw for (access-changed).
// trashed: the owner moved the document to Trash (4410, ADR-0011,
// decision 6). session-changed: the ticket was issued to another user than
// the page's — someone signed in as another user in this browser since the
// page was drawn (ADR-0014, «Уточнение 2026-10-27»). signed-out: the
// page's user signed out in another tab (or this one), which deleted this
// user's local copies and stopped the page's writer (ADR-0014, decision 7;
// ticket offline-resilience/04): the connection stops too, since its next
// ticket has no session. Each has its message,
// and Reload — but trashed only for the owner, whose reload shows the
// document in Trash; a member's would be a 404. generation-changed: the
// owner restored an earlier version (ADR-0017, decisions 5 and 6): the
// room of the old generation closed this page (4411), or the ticket was
// refused with a 409 because the document is in another generation than
// the page's Y.Doc — none of that Y.Doc may reach the new one. A page
// with no local copy and no unacknowledged change, whose own restore is
// not being confirmed, reloads by itself 1.5 s later (SaveStatus).
// update-required: the server runs the strict protocol and this page is
// older than it (4427, or a 426 at the ticket): only a reload brings the
// updated app. None reconnects by itself.
type CollaborationFinalStatus =
  | "access-changed"
  | "access-revoked"
  | "cannot-open"
  | "closed"
  | "content-error"
  | "deleted"
  | "generation-changed"
  | "invalid-change"
  | "protocol-conflict"
  | "rate-limited"
  | "reloaded-elsewhere"
  | "schema-mismatch"
  | "session-changed"
  | "signed-out"
  | "too-large"
  | "trashed"
  | "unavailable"
  | "update-required";

// Where a collaborative document's connection stands (ADR-0010, decision
// 11). connecting: not synced with the room yet since the page opened;
// saving: synced, with changes of this tab the server has not acknowledged;
// saved: synced, everything acknowledged; offline: the connection dropped,
// or the first one has not come up for a while, and attempts go on.
type CollaborationStatus =
  | "connecting"
  | "offline"
  | "saved"
  | "saving"
  | CollaborationFinalStatus;

// What the page reads off the connection.
type CollaborationConnectionState = {
  status: CollaborationStatus;
  // The first sync with the room is done: the editor may mount on the
  // Y.Doc (ADR-0010, decision 7). Stays true after a drop.
  isSynced: boolean;
  // The Y.Doc holds changes of this tab the server has not acknowledged:
  // closing the tab would lose them (beforeunload).
  hasUnconfirmedChanges: boolean;
  // The document changed after the first sync, here or elsewhere.
  hasChanged: boolean;
};

// Where the address of an image or file node points (ADR-0022, decision 3;
// ADR-0029, decision 5): at a document the signed-in user reads, or at a
// published page a guest reads by its token. Never an attribute of a node.
type AttachmentSource =
  | { kind: "document"; documentId: string }
  | { kind: "publication"; token: string };

// What the editor knows about the owner's web publication (ADR-0029), read
// once per page (GET /documents/:id/publication). unknown: not read yet (a
// new document, until its first edit created it); unavailable: there is no
// Publish to web here — publishing is off (the backend answered 404), the
// read failed (a control that cannot say whether the page is published
// would lie), or the user is not the owner of a stored, active document;
// ready: the publication, `null` when the document is not published.
type DocumentPublicationState =
  | { status: "ready"; publication: DocumentPublicationDto | null }
  | { status: "unavailable" }
  | { status: "unknown" };

export {
  type AttachmentSource,
  type DocumentPublicationState,
  type OfflineDocumentInfo,
  type OfflineOnlyDocument,
  type DocumentCopyStatus,
  type DraftSaveStatus,
  type CollaborationConnectionState,
  type CollaborationFinalStatus,
  type CollaborationStatus,
  type BlockType,
  type DocumentInsertItem,
  type DocumentTemplate,
  type EditorRecentDocument,
  type StoredDocument,
};
