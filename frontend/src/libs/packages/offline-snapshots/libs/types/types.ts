import { type DocumentAccessValue, type DocumentSpaceDto } from "@shared/index";

// What a page hands over to be kept (ADR-0023, decision 2).
type OfflineSnapshotInput = {
  userId: string;
  documentId: string;
  // `Y.encodeStateAsUpdate` of the page's Y.Doc.
  state: Uint8Array;
  title: string;
  excerpt: string;
  owner: { email: string; fullName: string } | null;
  access: DocumentAccessValue;
  createdAt: string;
  updatedAt: string;
  archivedAt: null | string;
  trashedAt: null | string;
  space: DocumentSpaceDto | null;
  generation: null | string;
  knownClientIds: readonly number[];
  schemaVersion: string;
  // The document was just opened online: its `lastOpenedAt` is now. A write
  // that only brings the snapshot up to date keeps the old one.
  isOpening: boolean;
};

// A snapshot without its Y.Doc: the list is built from these.
type OfflineSnapshotHead = Omit<OfflineSnapshotInput, "isOpening" | "state"> & {
  bytes: number;
  lastOpenedAt: number;
  savedAt: number;
};

type OfflineSnapshot = { head: OfflineSnapshotHead; state: Uint8Array };

// A head and whether it was saved by another version of the editor: such a
// snapshot is listed but not opened (ADR-0023, decision 7).
type OfflineSnapshotListItem = {
  head: OfflineSnapshotHead;
  isOutdated: boolean;
};

type OfflineSnapshotWriteResult = "disabled" | "failed" | "no-room" | "written";

type OfflineSnapshotReadResult =
  | { status: "found"; snapshot: OfflineSnapshot }
  | { status: "none" }
  | { status: "outdated"; head: OfflineSnapshotHead }
  | { status: "unavailable" };

// valid: the marker and the clock allow reading; expired: the session ended
// (the user's snapshots were erased); missing: no marker (a session from
// before the epoch, or storage that failed).
type OfflineSessionStatus = "expired" | "missing" | "valid";

export {
  type OfflineSessionStatus,
  type OfflineSnapshot,
  type OfflineSnapshotHead,
  type OfflineSnapshotInput,
  type OfflineSnapshotListItem,
  type OfflineSnapshotReadResult,
  type OfflineSnapshotWriteResult,
};
