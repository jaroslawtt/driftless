import { getDocumentSchemaVersion } from "@shared/index";
import {
  OfflineSnapshotRule,
  SESSION_EXPIRES_COOKIE_NAME,
} from "./libs/constants/constants";
import {
  deleteOfflineSnapshot,
  deleteOfflineSnapshotsOfUser,
  eraseSession,
  isOfflineStorageAvailable,
  readOfflineEnabled,
  readOfflineSnapshotHeads,
  readOfflineSnapshotRecord,
  readPersistAsked,
  readSessionMarker,
  writeOfflineEnabled,
  writeOfflineSnapshot,
  writePersistAsked,
  writeSessionMarker,
} from "./libs/packages/offline-snapshot-store/offline-snapshot-store";
import {
  type OfflineSessionStatus,
  type OfflineSnapshotHead,
  type OfflineSnapshotInput,
  type OfflineSnapshotListItem,
  type OfflineSnapshotReadResult,
  type OfflineSnapshotWriteResult,
} from "./libs/types/types";
import { settleWithin } from "~/libs/helpers/settle-within.helper";

// Per-user snapshots of the documents opened online (ADR-0023, decisions
// 2, 3, 5 and 6), kept in IndexedDB `driftless-offline` for reading without
// a network (tickets offline-first/04 and 05). The package never goes to the
// network. Every read and write is bounded by READ_TIMEOUT and answers with
// a value instead of throwing: the editor never waits for it.

const { CLOCK_SKEW, MAX_BYTES, READ_TIMEOUT } = OfflineSnapshotRule;

type Storage = {
  estimate?: () => Promise<{ quota?: number; usage?: number }>;
  persist?: () => Promise<boolean>;
};

const getStorageManager = (): Storage | undefined => {
  return typeof navigator === "undefined" ? undefined : navigator.storage;
};

// The smaller of MAX_BYTES and what the user already holds plus half of the
// free quota (ADR-0023, decision 2). Without `estimate()` it is MAX_BYTES.
const getBudget = async (ownBytes: number): Promise<number> => {
  try {
    const estimate = await getStorageManager()?.estimate?.();

    if (estimate?.quota === undefined) {
      return MAX_BYTES;
    }

    const free = Math.max(0, estimate.quota - (estimate.usage ?? 0));

    return Math.min(MAX_BYTES, ownBytes + Math.floor(free / 2));
  } catch {
    return MAX_BYTES;
  }
};

const readCookieValue = (cookieHeader: string): null | number => {
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");

    if (name === SESSION_EXPIRES_COOKIE_NAME) {
      const value = Number(rest.join("="));

      return Number.isSafeInteger(value) && value > 0 ? value : null;
    }
  }

  return null;
};

const getCookieHeader = (): string => {
  return typeof document === "undefined" ? "" : document.cookie;
};

// The end of the session the cookie `session-expires` names, or null.
const readSessionExpiryCookie = (
  cookieHeader: string = getCookieHeader(),
): null | number => {
  return readCookieValue(cookieHeader);
};

/**
 * Keeps the session marker's copy in IndexedDB in step with the cookie
 * (ADR-0023, decision 5): called after sign-in and sign-up and on the first
 * online open of a page. Reads `document.cookie`; without the cookie it
 * writes nothing and answers false. `highWaterAt` only grows.
 */
const recordSessionMarker = async (
  userId: string,
  {
    now = Date.now(),
    cookieHeader,
  }: { now?: number; cookieHeader?: string } = {},
): Promise<boolean> => {
  const expiresAt = readSessionExpiryCookie(cookieHeader);

  if (expiresAt === null || !isOfflineStorageAvailable()) {
    return false;
  }

  const previous = await settleWithin(readSessionMarker(), READ_TIMEOUT);
  const highWaterAt = Math.max(
    now,
    previous?.userId === userId ? previous.highWaterAt : 0,
  );

  return (
    (await settleWithin(
      writeSessionMarker({ userId, expiresAt, highWaterAt }),
      READ_TIMEOUT,
    )) === true
  );
};

/**
 * The session check before the snapshots are read or a list is drawn
 * (ADR-0023, decision 5): a marker exists, now is before the earlier of the
 * cookie's and the copy's end, and the clock has not stepped back more than
 * CLOCK_SKEW behind the greatest time seen. A marker with no cookie is an
 * ended session (the user cleared cookies or signed out). When the session
 * is over the user's snapshots and the marker are erased; the local copies
 * are another database and stay. No marker at all is `missing`: nothing is
 * erased (a session from before the epoch).
 */
const checkOfflineSession = async ({
  now = Date.now(),
  cookieHeader,
}: {
  now?: number;
  cookieHeader?: string;
} = {}): Promise<OfflineSessionStatus> => {
  if (!isOfflineStorageAvailable()) {
    return "missing";
  }

  const marker = await settleWithin(readSessionMarker(), READ_TIMEOUT);

  if (marker === undefined || marker === null) {
    return "missing";
  }

  const cookieExpiresAt = readSessionExpiryCookie(cookieHeader);
  const isOver =
    cookieExpiresAt === null ||
    now >= Math.min(cookieExpiresAt, marker.expiresAt) ||
    now < marker.highWaterAt - CLOCK_SKEW;

  if (isOver) {
    await settleWithin(eraseSession(marker.userId), READ_TIMEOUT);

    return "expired";
  }

  if (now > marker.highWaterAt) {
    await settleWithin(
      writeSessionMarker({ ...marker, highWaterAt: now }),
      READ_TIMEOUT,
    );
  }

  return "valid";
};

/**
 * Who the offline shell is for (ADR-0023, decision 5): the session check, and
 * with it the user the marker names. The shell has no server to ask.
 * `missing`: no marker, nothing can be opened; `expired`: the session ended.
 */
const readOfflineSessionUser = async (
  options: { now?: number; cookieHeader?: string } = {},
): Promise<
  | { status: "expired" }
  | { status: "missing" }
  | { status: "valid"; userId: string }
> => {
  const status = await checkOfflineSession(options);

  if (status === "expired") {
    return { status: "expired" };
  }

  if (status === "missing") {
    return { status: "missing" };
  }

  const marker = await settleWithin(readSessionMarker(), READ_TIMEOUT);

  return marker === undefined || marker === null
    ? { status: "missing" }
    : { status: "valid", userId: marker.userId };
};

/**
 * Erases the session marker's copy and the user's snapshots (Sign out,
 * ADR-0023, decision 3). The local copies are not touched.
 */
const eraseOfflineSession = async (userId: string): Promise<boolean> => {
  return (
    (await settleWithin(
      eraseSession(userId, { isSignOut: true }),
      READ_TIMEOUT,
    )) === true
  );
};

/**
 * Keeps one snapshot (ADR-0023, decision 2), after the check that the user
 * left the switch on. Evicts the least recently opened snapshots of the user
 * until the budget fits, never one named in `getProtectedIds` (documents
 * with unsent changes). Nothing else is evicted if the new snapshot still
 * does not fit: it is not written (`no-room`, a quiet console.warn once).
 */
const saveOfflineSnapshot = async (
  input: OfflineSnapshotInput,
  {
    getProtectedIds,
    now = Date.now(),
  }: {
    getProtectedIds?: () => Promise<ReadonlySet<string> | null>;
    now?: number;
  } = {},
): Promise<OfflineSnapshotWriteResult> => {
  if (!isOfflineStorageAvailable()) {
    return "failed";
  }

  const heads = await settleWithin(
    readOfflineSnapshotHeads(input.userId),
    READ_TIMEOUT,
  );
  const ownBytes = (heads ?? []).reduce((sum, { bytes }) => sum + bytes, 0);
  const protectedIds =
    (await settleWithin(
      getProtectedIds?.() ?? Promise.resolve(null),
      READ_TIMEOUT,
    )) ?? new Set<string>();
  const budget = await settleWithin(getBudget(ownBytes), READ_TIMEOUT);
  const result = await settleWithin(
    writeOfflineSnapshot(input, {
      now,
      budget: budget ?? MAX_BYTES,
      protectedIds,
    }),
    READ_TIMEOUT * 2,
  );

  if (result === "no-room") {
    console.warn(
      "Offline snapshot not saved: the budget is held by documents with unsent changes.",
    );
  }

  return result ?? "failed";
};

/**
 * Asks the browser once per user to keep the storage (ADR-0023, decision 2):
 * after the first snapshot and when the switch is turned on. The answer is
 * not shown; a refusal changes nothing.
 */
const requestPersistentStorage = async (userId: string): Promise<boolean> => {
  const manager = getStorageManager();

  if (manager?.persist === undefined) {
    return false;
  }

  const isAsked = await settleWithin(readPersistAsked(userId), READ_TIMEOUT);

  if (isAsked !== false) {
    return false;
  }

  try {
    await writePersistAsked(userId);

    return await manager.persist();
  } catch {
    return false;
  }
};

/**
 * Whether a snapshot is one this editor can open: the schema version of the
 * editor that wrote it is the running one (ADR-0023, decision 7). The
 * previous versions `isDocumentSchemaVersionAccepted` takes are not used:
 * a static render of an older node list could fail.
 */
const isSnapshotCurrent = ({
  schemaVersion,
}: Pick<OfflineSnapshotHead, "schemaVersion">): boolean => {
  return schemaVersion === getDocumentSchemaVersion();
};

/**
 * The user's snapshots without their Y.Docs, newest `updatedAt` first, for
 * the list without a network. After the session check: an ended session
 * answers an empty list and has erased the snapshots. null: the store failed
 * or the session cannot be told (`missing`).
 */
const listOfflineSnapshots = async (
  userId: string,
  options: { now?: number; cookieHeader?: string } = {},
): Promise<null | OfflineSnapshotListItem[]> => {
  const session = await checkOfflineSession(options);

  if (session === "expired") {
    return [];
  }

  const heads = await settleWithin(
    readOfflineSnapshotHeads(userId),
    READ_TIMEOUT,
  );

  if (heads === null) {
    return null;
  }

  return heads
    .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt))
    .map((head) => ({ head, isOutdated: !isSnapshotCurrent(head) }));
};

/**
 * One snapshot to open. `outdated` carries only the head: a snapshot of
 * another schema version is never handed over as a Y.Doc. Another user's
 * snapshot is never found (the key holds the user).
 */
const readOfflineSnapshot = async (
  userId: string,
  documentId: string,
  options: { now?: number; cookieHeader?: string } = {},
): Promise<OfflineSnapshotReadResult> => {
  const session = await checkOfflineSession(options);

  if (session === "expired") {
    return { status: "none" };
  }

  const record = await settleWithin(
    readOfflineSnapshotRecord(userId, documentId),
    READ_TIMEOUT,
  );

  if (record === null) {
    return { status: "unavailable" };
  }

  if (record.head === null) {
    return { status: "none" };
  }

  if (!isSnapshotCurrent(record.head)) {
    return { status: "outdated", head: record.head };
  }

  return record.snapshot === null
    ? { status: "none" }
    : { status: "found", snapshot: record.snapshot };
};

// 404 and 403 of the document, a final access status: the snapshot goes
// (ADR-0023, decision 2).
const removeOfflineSnapshot = async (
  userId: string,
  documentId: string,
): Promise<boolean> => {
  return (
    (await settleWithin(
      deleteOfflineSnapshot(userId, documentId),
      READ_TIMEOUT,
    )) === true
  );
};

const removeOfflineSnapshotsOfUser = async (
  userId: string,
): Promise<boolean> => {
  return (
    (await settleWithin(deleteOfflineSnapshotsOfUser(userId), READ_TIMEOUT)) ===
    true
  );
};

/** The "Make available offline" switch; on unless turned off. */
const readOfflineAvailable = async (userId: string): Promise<boolean> => {
  return (await settleWithin(readOfflineEnabled(userId), READ_TIMEOUT)) ?? true;
};

/**
 * Sets the switch (ADR-0023, decision 3). Off erases the user's snapshots in
 * the same transaction; on asks for persistent storage. True when stored.
 */
const writeOfflineAvailable = async (
  userId: string,
  isEnabled: boolean,
): Promise<boolean> => {
  const isStored =
    (await settleWithin(
      writeOfflineEnabled(userId, isEnabled),
      READ_TIMEOUT,
    )) === true;

  if (isStored && isEnabled) {
    void requestPersistentStorage(userId);
  }

  return isStored;
};

export {
  checkOfflineSession,
  getBudget,
  eraseOfflineSession,
  isSnapshotCurrent,
  listOfflineSnapshots,
  readOfflineAvailable,
  readOfflineSessionUser,
  readOfflineSnapshot,
  readSessionExpiryCookie,
  recordSessionMarker,
  removeOfflineSnapshot,
  removeOfflineSnapshotsOfUser,
  requestPersistentStorage,
  saveOfflineSnapshot,
  writeOfflineAvailable,
};
