import {
  CollaborationCloseCode,
  DEFAULT_DOCUMENT_TITLE,
  DocumentAccess,
  type DocumentContent,
  type DocumentRoleValue,
  getDocumentExcerpt,
  getDocumentTitle,
} from "@shared/index";
import { CollaborationRoomUnreadableError } from "../../exceptions/exceptions";
import {
  type ICollaborationConnection,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";
import {
  type CollaborationRoomLimits,
  type CollaborationRoomTiming,
} from "../../types/types";
import {
  HistoryScheduler,
  type HistorySchedulerTiming,
} from "../history-scheduler/history-scheduler";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import {
  type DocumentCommentChange,
  type IDocumentCommentListener,
} from "~/packages/document-comments/document-comments";
import {
  type DocumentAccessChange,
  type IDocumentAccessListener,
} from "~/packages/document-sharing/document-sharing";
import {
  type IRestoreCoordinator,
  type RestoreExclusiveAccess,
  type RestoreRoomState,
  RestoreStateChangedError,
} from "~/packages/document-versions/document-versions";
import {
  type DocumentRepository,
  getDocumentSearchFields,
  type IDocumentLifecycleListener,
  type ILiveDocumentSource,
  type LiveDocumentObject,
} from "~/packages/documents/documents";
import { type SessionRepository } from "~/packages/sessions/session.repository";
import { type ISessionRevocationListener } from "~/packages/sessions/sessions";

type Timer = ReturnType<typeof setTimeout>;

type Constructor = {
  documentRepository: Pick<
    DocumentRepository,
    "findAccessibleCollaborationState" | "saveCollaborationState"
  > &
    Partial<Pick<DocumentRepository, "findGeneration">>;
  // Automatic history points (ADR-0017, decision 3); without it the
  // registry plans none.
  history?: {
    capture: (
      documentId: string,
      reason: "changed" | "opened",
    ) => Promise<unknown>;
    timing: HistorySchedulerTiming;
  };
  limits: CollaborationRoomLimits;
  // The clock of access changes, the one `accessReadAt` is read on
  // (CollaborationService.admit): performance.now(), monotonic, so a step
  // of the system clock back cannot hide a change from join (ticket
  // collaboration-debt/04). Tests pass their own.
  now?: () => number;
  protocols: readonly ICollaborationProtocol[];
  sessionRepository: Pick<SessionRepository, "findValidTokenHashes">;
  timing: CollaborationRoomTiming;
};

type JoinParameters = {
  documentId: string;
  protocol: string;
};

type Pending = {
  bytes: number;
  messages: Uint8Array[];
};

// One document's room and everything the registry tracks around it.
type RoomEntry = {
  // The last change the room accepted, and the one the last write carried:
  // while they differ, the room is ahead of the row.
  changedAt: Date | null;
  closeTimer: null | Timer;
  connections: Set<ICollaborationConnection>;
  documentId: string;
  // Content changes accepted since the room was built (ADR-0017, decision
  // 5): a restore token is bound to it.
  acceptedChanges: number;
  // The generation the room was built from; every write is conditional on
  // it (ADR-0017, decision 4). Null until the room is read.
  generation: null | string;
  // Messages that arrived while a restore held the room, per connection,
  // in order; replayed if the restore did not replace it, dropped if it did.
  held: Map<ICollaborationConnection, Pending>;
  // The last comment notice per thread that arrived while a restore held the
  // room, in order of arrival: sent after a release, dropped when the room
  // closes or is replaced (the clients read the list again at their next
  // sync).
  heldNotices: Map<string, DocumentCommentChange>;
  // This room's identity: a restore token never survives a new instance.
  instanceId: string;
  // After a restore replaced the document: the room accepts and writes
  // nothing more.
  isDetached: boolean;
  isFrozen: boolean;
  // When the oldest change not yet written was accepted (Date.now()).
  firstUnsavedAt: null | number;
  // The version the room was built from while the row has no state yet:
  // the first write is conditional on it. null once a state is stored.
  initialVersion: null | number;
  isClosed: boolean;
  isDirty: boolean;
  // A write of this room has found or made the document's history baseline.
  isHistoryReady: boolean;
  opening: Promise<void>;
  // Messages that came before the room was open, per connection, in order.
  pending: Map<ICollaborationConnection, Pending>;
  protocol: ICollaborationProtocol;
  room: ICollaborationRoom | null;
  // The hash of title and search text this room last wrote (ADR-0018,
  // decision 3); null until its first write, which compares with the row.
  savedSearchTextHash: null | string;
  saveTimer: null | Timer;
  savedChangeAt: Date | null;
  // Writes of one room run one after another.
  saving: Promise<void>;
};

// A member's last access change: the new role, or null once removed.
type AccessChange = {
  at: number;
  role: DocumentRoleValue | null;
};

// How long an access change is remembered for connections still between
// the upgrade's read and their join (milliseconds pass there; a minute is
// ample).
const ACCESS_CHANGE_MEMORY = 60_000;

// Close code for a room that could not be opened for a reason of the
// server's own (a database error): the client reconnects.
const INTERNAL_ERROR_CLOSE_CODE = 1011;

// The rooms of this process, one per document whatever the protocol
// (ADR-0010, decision 2, «Уточнение 2026-10-06»). The registry opens a room
// for a document's first connection, with one opening per document however
// many connect at once, plans its writes (decision 5) — the first one only
// after an accepted change, so opening a document writes nothing —, closes
// it `closeDelay` after its last connection left, and answers GET
// /documents/:id for an open room (decision 7). A connection to a document
// open in another protocol is closed with PROTOCOL_CONFLICT. It closes the
// connections an access change ends (decision 10): a member's new role
// with ROLE_CHANGED, a removed member with ACCESS_REVOKED, a revoked
// session, or one found expired by the check every
// `sessionCheckInterval`, with SESSION_ENDED. A document moved to Trash
// closes its room with DOCUMENT_TRASHED (ADR-0011, decision 6).
class CollaborationRoomRegistry
  implements
    IDocumentAccessListener,
    IDocumentCommentListener,
    IDocumentLifecycleListener,
    ILiveDocumentSource,
    IRestoreCoordinator,
    ISessionRevocationListener
{
  // Documents whose restore is committing: no room opens or accepts a
  // connection for them meanwhile (a room built from the old row would be
  // stale the moment the transaction commits).
  private readonly restoring = new Set<string>();

  // By `<documentId>:<userId>`: the upgrade reads the role before Bun opens
  // the connection, and a change in between finds no connection to close;
  // join looks here instead.
  private readonly accessChanges = new Map<string, AccessChange>();

  private readonly closing = new Map<string, Promise<void>>();

  // close() removes the entry before its last asynchronous write finishes.
  // Keep a detached snapshot over that interval, and after a failed write.
  private readonly closingSnapshots = new Map<
    string,
    { content: DocumentContent } | { error: unknown }
  >();

  private readonly snapshotRequests = new Map<string, Promise<void>>();

  private readonly failedClosures = new Map<string, RoomEntry>();

  private readonly recoveringClosures = new Map<string, Promise<void>>();

  private readonly connectionEntries = new Map<
    ICollaborationConnection,
    RoomEntry
  >();

  private readonly connectionsPerUser = new Map<string, number>();

  private readonly documentRepository: Constructor["documentRepository"];

  private readonly entries = new Map<string, RoomEntry>();

  private readonly history: HistoryScheduler | null;

  private isStopping = false;

  private readonly limits: CollaborationRoomLimits;

  private readonly now: () => number;

  private readonly protocols: ReadonlyMap<string, ICollaborationProtocol>;

  private sessionCheckTimer: null | ReturnType<typeof setInterval> = null;

  private readonly sessionRepository: Constructor["sessionRepository"];

  private readonly timing: CollaborationRoomTiming;

  public constructor({
    documentRepository,
    history,
    limits,
    now = () => performance.now(),
    protocols,
    sessionRepository,
    timing,
  }: Constructor) {
    this.documentRepository = documentRepository;
    this.sessionRepository = sessionRepository;
    this.limits = limits;
    this.now = now;
    this.protocols = new Map(
      protocols.map((protocol) => [protocol.name, protocol]),
    );
    this.timing = timing;
    this.history =
      history === undefined
        ? null
        : new HistoryScheduler({
            capture: async (documentId, reason) => {
              await this.flushForHistory(documentId);
              return await history.capture(documentId, reason);
            },
            timing: history.timing,
          });
  }

  // Every room is written and closed, its connections with `code`: between
  // tests, and through shutDown.
  public async closeAll(
    code: number = CollaborationCloseCode.SERVER_RESTART,
  ): Promise<void> {
    await Promise.all(
      [...this.entries.values()].map((entry) => this.close(entry, code)),
    );
    await Promise.all(this.closing.values());
    await this.recoverClosedRooms();
  }

  // Closes every open connection whose session has expired (or is gone)
  // with SESSION_ENDED: run every `sessionCheckInterval` while connections
  // are open, one query for all of them. A failed query is logged; the next
  // check tries again.
  public async checkSessions(): Promise<void> {
    const connections = [...this.connectionEntries.keys()];
    const tokenHashes = [
      ...new Set(connections.map((connection) => connection.sessionTokenHash)),
    ];

    if (tokenHashes.length === 0) {
      return;
    }

    try {
      const valid = await this.sessionRepository.findValidTokenHashes({
        now: new Date(),
        tokenHashes,
      });

      for (const connection of connections) {
        if (
          !valid.has(connection.sessionTokenHash) &&
          this.connectionEntries.has(connection)
        ) {
          connection.close(CollaborationCloseCode.SESSION_ENDED);
        }
      }
    } catch (error: unknown) {
      console.error(
        "Collaboration could not check sessions",
        toSafeLogEntry(error),
      );
    }
  }

  // One document's restore operations (ADR-0017, decisions 4–5): they run
  // in the same queue as history captures, after the room's accepted
  // changes are in the row. Throws when they cannot be written.
  public async exclusive<T>(
    documentId: string,
    work: (access: RestoreExclusiveAccess) => Promise<T>,
  ): Promise<T> {
    return await this.enqueue(documentId, async () => {
      await this.settleForRestore(documentId);

      return await work({
        state: () => this.describeRoom(documentId),
        replace: async (expected, commit) =>
          await this.replaceDocument(documentId, expected, commit),
      });
    });
  }

  // The document as its room holds it, while the room has accepted a change
  // its last write did not carry; null otherwise, and the row is current.
  public findLive(documentId: string): LiveDocumentObject | null {
    const entry = this.entries.get(documentId);

    if (
      entry === undefined ||
      entry.room === null ||
      entry.changedAt === null ||
      entry.changedAt === entry.savedChangeAt
    ) {
      return null;
    }

    const content = entry.room.getContent();

    return {
      content,
      title: getDocumentTitle({ content, fallback: DEFAULT_DOCUMENT_TITLE }),
      updatedAt: entry.changedAt,
    };
  }

  // A comment thread changed (ADR-0019, decision 3). Only an open, live room
  // tells its connections: no room, one still opening or closing, one held
  // by a restore or detached by it says nothing. The clients read the list
  // again on their next sync, which covers what is skipped here.
  public onCommentThreadChanged(change: DocumentCommentChange): void {
    const entry = this.entries.get(change.documentId);

    if (
      entry === undefined ||
      entry.room === null ||
      entry.isClosed ||
      entry.isDetached
    ) {
      return;
    }

    if (entry.isFrozen) {
      // Re-inserted, so the map keeps the order of the latest arrivals.
      entry.heldNotices.delete(change.threadId);
      entry.heldNotices.set(change.threadId, change);

      return;
    }

    entry.room.announceComment({
      threadId: change.threadId,
      version: change.version,
      deleted: change.deleted,
    });
  }

  public async captureCurrent(
    documentId: string,
  ): Promise<DocumentContent | null> {
    const entry = this.entries.get(documentId);
    if (entry !== undefined && entry.room === null) {
      await entry.opening;
      // Re-read: opening may have closed or replaced this entry.
      if (this.entries.get(documentId) !== entry || entry.room !== null) {
        return await this.captureCurrent(documentId);
      }
    }
    return this.readCurrentSnapshot(documentId);
  }

  private readCurrentSnapshot(documentId: string): DocumentContent | null {
    const entry = this.entries.get(documentId);
    if (entry?.room !== null && entry?.room !== undefined) {
      return structuredClone(entry.room.getContent());
    }
    const closing = this.closingSnapshots.get(documentId);
    if (closing === undefined) return null;
    if ("error" in closing) throw closing.error;
    return structuredClone(closing.content);
  }

  // Keep captures ordered until the history transaction finishes. The read of
  // getContent is the capture's linearization point, invoked by the caller
  // under the parent DB lock. Later updates belong to later snapshots.
  // No DB lock is held while a room opens.
  public async withCurrentSnapshot<T>(
    documentId: string,
    callback: (readContent: () => DocumentContent | null) => Promise<T>,
  ): Promise<T> {
    return await this.enqueue(documentId, async () => {
      await this.captureCurrent(documentId);
      return await callback(() => this.readCurrentSnapshot(documentId));
    });
  }

  // One document's captures and restores run one after another.
  private async enqueue<T>(
    documentId: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const previous = this.snapshotRequests.get(documentId) ?? Promise.resolve();
    const result = previous.then(task);
    const completed = result.then(
      () => {},
      () => {},
    );
    this.snapshotRequests.set(documentId, completed);
    try {
      return await result;
    } finally {
      if (this.snapshotRequests.get(documentId) === completed)
        this.snapshotRequests.delete(documentId);
    }
  }

  public async onDocumentsPurged(
    documentIds: readonly string[],
  ): Promise<void> {
    for (const id of documentIds) {
      const entry = this.failedClosures.get(id);
      if (entry !== undefined) {
        this.destroyClosedRoom(entry);
      }
      this.closingSnapshots.delete(id);
      this.history?.forget(id);
    }
  }

  // Whether a protocol of this name exists: the upgrade answers 404
  // otherwise.
  public hasProtocol(name: string): boolean {
    return this.protocols.has(name);
  }

  // False once the process is stopping: the upgrade route refuses then.
  public isAccepting(): boolean {
    return !this.isStopping;
  }

  public join(
    connection: ICollaborationConnection,
    { documentId, protocol: name }: JoinParameters,
  ): void {
    const protocol = this.protocols.get(name);

    if (this.isStopping) {
      connection.close(CollaborationCloseCode.SERVER_RESTART);

      return;
    }

    if (protocol === undefined) {
      connection.close(INTERNAL_ERROR_CLOSE_CODE);

      return;
    }

    // A restore is committing: whatever room this would join or open is
    // about to be stale. The client reconnects with a new ticket.
    if (this.restoring.has(documentId)) {
      connection.close(CollaborationCloseCode.SERVER_RESTART);

      return;
    }

    const existing = this.entries.get(documentId);

    // The connection belongs to another generation than the room's.
    if (
      existing?.generation !== null &&
      existing?.generation !== undefined &&
      connection.generation !== undefined &&
      connection.generation !== null &&
      connection.generation !== existing.generation
    ) {
      connection.close(CollaborationCloseCode.GENERATION_CHANGED);

      return;
    }

    if (existing !== undefined && existing.protocol !== protocol) {
      connection.close(CollaborationCloseCode.PROTOCOL_CONFLICT);

      return;
    }

    const userConnections = this.connectionsPerUser.get(connection.userId) ?? 0;

    if (userConnections >= this.limits.maxConnectionsPerUser) {
      connection.close(CollaborationCloseCode.RATE_LIMITED);

      return;
    }

    if (this.isAccessChangedSinceRead(connection, documentId)) {
      return;
    }

    this.connectionsPerUser.set(connection.userId, userConnections + 1);
    this.startSessionChecks();

    const entry = existing ?? this.openEntry({ documentId, protocol });

    if (entry.closeTimer !== null) {
      clearTimeout(entry.closeTimer);
      entry.closeTimer = null;
    }

    entry.connections.add(connection);
    this.connectionEntries.set(connection, entry);

    if (entry.room === null) {
      entry.pending.set(connection, { bytes: 0, messages: [] });
    } else {
      entry.room.join(connection);
    }
  }

  // The last connection's leave writes the room at once and plans its
  // close.
  public leave(connection: ICollaborationConnection): void {
    const entry = this.connectionEntries.get(connection);

    if (entry === undefined) {
      return;
    }

    this.connectionEntries.delete(connection);
    this.forgetConnection(connection);

    if (this.connectionEntries.size === 0) {
      this.stopSessionChecks();
    }

    entry.connections.delete(connection);
    entry.pending.delete(connection);
    entry.room?.leave(connection);

    if (entry.isClosed || entry.connections.size > 0) {
      return;
    }

    void this.flush(entry);
    entry.closeTimer = setTimeout(() => {
      if (entry.connections.size === 0) {
        void this.close(entry);
      }
    }, this.timing.closeDelay);
  }

  public message(
    connection: ICollaborationConnection,
    message: Uint8Array,
  ): void {
    const entry = this.connectionEntries.get(connection);

    if (entry === undefined || entry.isDetached) {
      return;
    }

    if (entry.isFrozen) {
      this.hold(entry, connection, message);

      return;
    }

    if (entry.room !== null) {
      entry.room.message(connection, message);

      return;
    }

    const pending = entry.pending.get(connection);

    if (pending === undefined) {
      return;
    }

    pending.bytes += message.length;

    if (pending.bytes > this.limits.maxPendingBytes) {
      entry.pending.delete(connection);
      connection.close(CollaborationCloseCode.DOCUMENT_TOO_LARGE);

      return;
    }

    pending.messages.push(message);
  }

  // The member left the document: their connections to it close with
  // ACCESS_REVOKED, held to a viewer's role by their room until the socket
  // is gone. The owner's never do (the owner is never a member).
  public onMemberRemoved({ documentId, userId }: DocumentAccessChange): void {
    const entry = this.entries.get(documentId);

    this.rememberAccessChange({ documentId, role: null, userId });

    for (const connection of this.findMemberConnections({
      documentId,
      userId,
    })) {
      entry?.room?.setRole(connection, DocumentAccess.VIEWER);
      connection.close(CollaborationCloseCode.ACCESS_REVOKED);
    }
  }

  // The documents moved to Trash (ADR-0011, decision 6): each one's room,
  // if open, closes its connections with DOCUMENT_TRASHED, owner's and
  // members' alike, writes the changes they made before and is destroyed;
  // this resolves once those writes are done. A room already closing on its
  // own (its close delay, closeAll), or closed by another trash of the same
  // document, is out of `entries`: its close is awaited instead, so the
  // caller's answer still comes after the write. The room leaves `entries` at
  // once, so a connection that joins later opens a new room, whose read of
  // the row finds no access (a document in Trash opens for no one) and
  // closes it with DOCUMENT_DELETED.
  public async onDocumentsTrashed(
    documentIds: readonly string[],
  ): Promise<void> {
    await Promise.all(
      documentIds.map(async (documentId) => {
        const entry = this.entries.get(documentId);

        await (entry === undefined
          ? this.closing.get(documentId)
          : this.close(entry, CollaborationCloseCode.DOCUMENT_TRASHED));
      }),
    );
  }

  // The documents deleted with their owner's account (ADR-0024, decision
  // 11), after that commit: each one's room, if open (or still opening),
  // closes its connections with DOCUMENT_DELETED and is destroyed without a
  // write, since there is no row to write to and nothing to keep; unlike
  // onDocumentsTrashed. A write already running finds no row and ends the
  // same way. What a room closed earlier kept (a failed final write, its
  // closing snapshot, a pending history point) is dropped, as for a purge.
  // A connection that joins later opens a new room, which finds no row and
  // closes it with DOCUMENT_DELETED.
  public async onDocumentsDeleted(
    documentIds: readonly string[],
  ): Promise<void> {
    await Promise.all(
      documentIds.map(async (documentId) => {
        const entry = this.entries.get(documentId);

        if (entry !== undefined) {
          await this.close(
            entry,
            CollaborationCloseCode.DOCUMENT_DELETED,
            true,
          );
        }
      }),
    );
    await this.onDocumentsPurged(documentIds);
  }

  // The member's role is now `role`: each of their connections to the
  // document admitted with another role is told so with ROLE_CHANGED, and
  // its room holds it to the new role until the socket is gone (a viewer's
  // change is then closed again, not applied). One with the same role is
  // left alone: a join that kept the role, or the same role set twice.
  public onRoleChanged({
    documentId,
    role,
    userId,
  }: DocumentAccessChange & { role: DocumentRoleValue }): void {
    const entry = this.entries.get(documentId);

    this.rememberAccessChange({ documentId, role, userId });

    for (const connection of this.findMemberConnections({
      documentId,
      userId,
    })) {
      if (connection.role !== role) {
        entry?.room?.setRole(connection, role);
        connection.close(CollaborationCloseCode.ROLE_CHANGED);
      }
    }
  }

  // Sign-out: every connection of that session closes with SESSION_ENDED;
  // the same user's other sessions stay.
  public onSessionRevoked(tokenHash: string): void {
    for (const connection of [...this.connectionEntries.keys()]) {
      if (connection.sessionTokenHash === tokenHash) {
        connection.close(CollaborationCloseCode.SESSION_ENDED);
      }
    }
  }

  // On SIGTERM and SIGINT: no new connection joins, then every room is
  // written and its connections closed with SERVER_RESTART, so clients
  // reconnect to the next process.
  public async shutDown(): Promise<void> {
    this.isStopping = true;
    await this.closeAll(CollaborationCloseCode.SERVER_RESTART);
  }

  // Writes the room, if it has changes, and destroys it; its connections
  // are closed with `code` first, so no change comes after the last write.
  // A room closed for a conflict (`isDiscarded`) writes nothing.
  private async close(
    entry: RoomEntry,
    code?: number,
    isDiscarded = false,
  ): Promise<void> {
    if (entry.isClosed) {
      if (isDiscarded) {
        entry.isDirty = false;
        this.destroyClosedRoom(entry);
      }
      return;
    }

    entry.isClosed = true;
    if (!isDiscarded && entry.room !== null) {
      try {
        this.closingSnapshots.set(entry.documentId, {
          content: structuredClone(entry.room.getContent()),
        });
      } catch (error: unknown) {
        this.closingSnapshots.set(entry.documentId, { error });
      }
    }
    this.forget(entry);

    if (isDiscarded) {
      entry.isDirty = false;
    }

    for (const connection of [...entry.connections]) {
      if (code !== undefined) {
        connection.close(code);
      }
    }

    const closed = (async (): Promise<void> => {
      await entry.opening;
      await this.flush(entry);
      if (entry.isDirty) {
        this.failedClosures.set(entry.documentId, entry);
      } else {
        // Changes are in the row: the check at closing (ADR-0017, decision
        // 3). A discarded room has nothing to record.
        if (isDiscarded) this.history?.forget(entry.documentId);
        else await this.history?.settle(entry.documentId);
        this.destroyClosedRoom(entry);
      }
    })();

    this.closing.set(entry.documentId, closed);
    await closed;

    if (this.closing.get(entry.documentId) === closed) {
      this.closing.delete(entry.documentId);
    }
  }

  private destroyClosedRoom(entry: RoomEntry): void {
    this.forget(entry);
    if (this.failedClosures.get(entry.documentId) === entry) {
      this.failedClosures.delete(entry.documentId);
    }
    this.closingSnapshots.delete(entry.documentId);
    const room = entry.room;
    entry.room = null;
    room?.destroy();
  }

  // The room could not open: every connection is closed with `code`, and a
  // room already built (its presence timer included) is destroyed.
  private fail(entry: RoomEntry, code: number): void {
    entry.isClosed = true;
    this.forget(entry);
    entry.room?.destroy();
    entry.room = null;

    for (const connection of [...entry.connections]) {
      connection.close(code);
    }
  }

  private flush(entry: RoomEntry): Promise<void> {
    entry.saving = entry.saving.then(() => this.save(entry));

    return entry.saving;
  }

  // An automatic point covers only what is in the row: write the room's
  // accepted changes first, and fail (the scheduler retries) if they could
  // not be written, so a point never claims content the row lacks.
  private async flushForHistory(documentId: string): Promise<void> {
    const entry =
      this.entries.get(documentId) ?? this.failedClosures.get(documentId);
    if (entry === undefined) return;
    await this.flush(entry);
    if (entry.isDirty) throw new Error("The room has changes not yet saved");
  }

  private forget(entry: RoomEntry): void {
    for (const timer of [entry.closeTimer, entry.saveTimer]) {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }

    entry.closeTimer = null;
    entry.saveTimer = null;

    if (this.entries.get(entry.documentId) === entry) {
      this.entries.delete(entry.documentId);
    }
  }

  // A member's connections to one document, the owner's left out.
  private findMemberConnections({
    documentId,
    userId,
  }: DocumentAccessChange): ICollaborationConnection[] {
    return [...(this.entries.get(documentId)?.connections ?? [])].filter(
      (connection) =>
        connection.userId === userId &&
        connection.role !== DocumentAccess.OWNER,
    );
  }

  private describeRoom(documentId: string): RestoreRoomState {
    const entry = this.entries.get(documentId);

    // A room still opening is a room too: it will hold the row it reads.
    return entry === undefined || entry.isClosed
      ? { acceptedChanges: 0, instanceId: null }
      : {
          acceptedChanges: entry.acceptedChanges,
          instanceId: entry.instanceId,
        };
  }

  // Everything the room accepted is in the row, or this throws: a closing
  // room is awaited, a failed final write retried, an opening finished and
  // the open room flushed.
  private async settleForRestore(documentId: string): Promise<void> {
    await this.closing.get(documentId);
    await this.recoverClosedRoom(documentId);

    if (this.failedClosures.has(documentId)) {
      throw new Error("The previous room has changes that could not be saved");
    }

    const entry = this.entries.get(documentId);

    if (entry === undefined) {
      return;
    }

    await entry.opening;

    if (entry.room !== null && !entry.isClosed) {
      await this.flush(entry);

      if (entry.isDirty) {
        throw new Error("The room has changes not yet saved");
      }
    }
  }

  // Holds the room while `commit` runs, then detaches it if the document
  // was replaced (ADR-0017, decision 5, steps 3–5). A room that accepted a
  // change, or a room that appeared, since `expected` was read is a
  // RestoreStateChangedError: the change would be erased by the replacement.
  private async replaceDocument<T>(
    documentId: string,
    expected: RestoreRoomState,
    commit: () => Promise<{ replaced: boolean; value: T }>,
  ): Promise<T> {
    const entry = this.entries.get(documentId);
    const live = this.describeRoom(documentId);

    if (
      live.instanceId !== expected.instanceId ||
      live.acceptedChanges !== expected.acceptedChanges ||
      (entry !== undefined && (entry.room === null || entry.isDirty))
    ) {
      throw new RestoreStateChangedError();
    }

    this.restoring.add(documentId);

    if (entry !== undefined) {
      entry.isFrozen = true;
    }

    try {
      let result: { replaced: boolean; value: T };

      try {
        result = await commit();
      } catch (error: unknown) {
        await this.settleFailedCommit(documentId, entry);

        throw error;
      }

      if (entry !== undefined) {
        if (result.replaced) {
          await this.detach(entry);
        } else {
          this.release(entry);
        }
      }

      return result.value;
    } finally {
      this.restoring.delete(documentId);
    }
  }

  // The commit threw: the transaction may or may not have committed (a
  // lost answer after COMMIT looks the same as a rollback). The row's
  // generation tells. Unchanged: the room goes on and its held messages are
  // applied. Changed, or not readable: the room is closed for a retryable
  // reconnect, and every write it still attempts is conditional on its
  // generation, so a stale one lands nowhere.
  private async settleFailedCommit(
    documentId: string,
    entry: RoomEntry | undefined,
  ): Promise<void> {
    if (entry === undefined) {
      return;
    }

    let current: null | string = null;

    try {
      current =
        (await this.documentRepository.findGeneration?.(documentId)) ?? null;
    } catch (error: unknown) {
      console.error(
        "Collaboration could not read a generation",
        toSafeLogEntry(error),
      );
    }

    if (current !== null && current === entry.generation) {
      this.release(entry);

      return;
    }

    entry.isFrozen = false;
    entry.held.clear();
    entry.heldNotices.clear();
    await this.close(
      entry,
      current === null
        ? CollaborationCloseCode.SERVER_RESTART
        : CollaborationCloseCode.GENERATION_CHANGED,
      current !== null,
    );
  }

  private async detach(entry: RoomEntry): Promise<void> {
    entry.isDetached = true;
    entry.isFrozen = false;
    entry.held.clear();
    entry.heldNotices.clear();
    await this.close(entry, CollaborationCloseCode.GENERATION_CHANGED, true);
  }

  // The restore did not replace the document: the messages that waited go to
  // the room in their order.
  private release(entry: RoomEntry): void {
    entry.isFrozen = false;

    const held = [...entry.held];
    const notices = [...entry.heldNotices.values()];

    entry.held.clear();
    entry.heldNotices.clear();

    if (entry.isClosed || entry.room === null) {
      return;
    }

    for (const notice of notices) {
      entry.room.announceComment({
        threadId: notice.threadId,
        version: notice.version,
        deleted: notice.deleted,
      });
    }

    for (const [connection, { messages }] of held) {
      if (!entry.connections.has(connection)) {
        continue;
      }

      for (const message of messages) {
        entry.room.message(connection, message);
      }
    }
  }

  // The existing limits of a room that is not open: past them the
  // connection is closed and nothing is acknowledged.
  private hold(
    entry: RoomEntry,
    connection: ICollaborationConnection,
    message: Uint8Array,
  ): void {
    const held = entry.held.get(connection) ?? { bytes: 0, messages: [] };

    held.bytes += message.length;

    if (held.bytes > this.limits.maxPendingBytes) {
      entry.held.delete(connection);
      connection.close(CollaborationCloseCode.DOCUMENT_TOO_LARGE);

      return;
    }

    held.messages.push(message);
    entry.held.set(connection, held);
  }

  private forgetConnection(connection: ICollaborationConnection): void {
    const count = (this.connectionsPerUser.get(connection.userId) ?? 1) - 1;

    if (count > 0) {
      this.connectionsPerUser.set(connection.userId, count);
    } else {
      this.connectionsPerUser.delete(connection.userId);
    }
  }

  // Whether the user's access changed after the upgrade began reading the
  // role this connection carries: then it is closed instead of joining,
  // with ACCESS_REVOKED when the member was removed, ROLE_CHANGED when the
  // role is another. A change the read may already have seen counts too
  // (the client takes a new ticket); the owner's connections never close.
  private isAccessChangedSinceRead(
    connection: ICollaborationConnection,
    documentId: string,
  ): boolean {
    const change = this.accessChanges.get(`${documentId}:${connection.userId}`);

    if (
      change === undefined ||
      change.at < connection.accessReadAt ||
      connection.role === DocumentAccess.OWNER ||
      change.role === connection.role
    ) {
      return false;
    }

    connection.close(
      change.role === null
        ? CollaborationCloseCode.ACCESS_REVOKED
        : CollaborationCloseCode.ROLE_CHANGED,
    );

    return true;
  }

  private markChanged(entry: RoomEntry): void {
    const now = Date.now();

    entry.acceptedChanges += 1;
    entry.isDirty = true;
    entry.changedAt = new Date(now);
    entry.firstUnsavedAt ??= now;
    this.planSave(entry);
    this.history?.noteChange(entry.documentId);
  }

  // Opens the room with the access of its first connection. A connection
  // whose user can no longer reach the document is closed alone with
  // DOCUMENT_DELETED (no access reads as missing), and the next one tries.
  // `previous`: the close of this document's room before this one, which
  // writes first.
  private async open(
    entry: RoomEntry,
    previous: Promise<void> | undefined,
  ): Promise<void> {
    try {
      await previous;
      // Only this document's recovery can delay its opening. Other failed
      // final writes retry in the background, once per document.
      for (const id of this.failedClosures.keys()) {
        if (id !== entry.documentId) {
          void this.recoverClosedRoom(id).catch((error: unknown) => {
            console.error(
              "Collaboration could not recover a closed room",
              toSafeLogEntry(error),
            );
          });
        }
      }
      await this.recoverClosedRoom(entry.documentId);
      if (this.failedClosures.has(entry.documentId)) {
        throw new Error(
          "The previous room has changes that could not be saved",
        );
      }

      let room: ICollaborationRoom | null = null;

      for (const candidate of entry.connections) {
        room = await this.readRoom(entry, candidate.userId);

        if (room !== null || entry.isClosed) {
          break;
        }

        // Out of the room now; its leave, when the socket closes, still
        // counts it off its user.
        entry.pending.delete(candidate);
        entry.connections.delete(candidate);
        candidate.close(CollaborationCloseCode.DOCUMENT_DELETED);
      }

      if (room === null) {
        this.fail(entry, CollaborationCloseCode.DOCUMENT_DELETED);

        return;
      }

      if (entry.isClosed) {
        room.destroy();

        return;
      }

      entry.room = room;
      this.history?.noteOpened(entry.documentId);

      // A connection bound to another generation than the one just read
      // never joins (a restore committed after its ticket).
      for (const connection of [...entry.connections]) {
        if (
          connection.generation !== undefined &&
          connection.generation !== null &&
          connection.generation !== entry.generation
        ) {
          entry.pending.delete(connection);
          entry.connections.delete(connection);
          connection.close(CollaborationCloseCode.GENERATION_CHANGED);
        }
      }

      for (const connection of entry.connections) {
        room.join(connection);

        for (const message of entry.pending.get(connection)?.messages ?? []) {
          room.message(connection, message);
        }
      }

      entry.pending.clear();
    } catch (error: unknown) {
      if (error instanceof CollaborationRoomUnreadableError) {
        console.error("Collaboration room cannot open the stored document");
        this.fail(entry, CollaborationCloseCode.CANNOT_OPEN);

        return;
      }

      console.error("Collaboration room could not open", toSafeLogEntry(error));
      this.fail(entry, INTERNAL_ERROR_CLOSE_CODE);
    }
  }

  private openEntry({
    documentId,
    protocol,
  }: {
    documentId: string;
    protocol: ICollaborationProtocol;
  }): RoomEntry {
    const entry: RoomEntry = {
      acceptedChanges: 0,
      changedAt: null,
      closeTimer: null,
      connections: new Set(),
      documentId,
      firstUnsavedAt: null,
      generation: null,
      held: new Map(),
      heldNotices: new Map(),
      initialVersion: null,
      instanceId: crypto.randomUUID(),
      isClosed: false,
      isDetached: false,
      isDirty: false,
      isFrozen: false,
      isHistoryReady: false,
      savedSearchTextHash: null,
      opening: Promise.resolve(),
      pending: new Map(),
      protocol,
      room: null,
      saveTimer: null,
      savedChangeAt: null,
      saving: Promise.resolve(),
    };

    // Read now, not in open(): once this room closes, `closing` holds its
    // own close, which waits for this opening, and open() waiting for it
    // would never end (a trash or closeAll while the room opens).
    const previous = this.closing.get(documentId);

    this.entries.set(documentId, entry);
    // After join has added the connection that opens it.
    entry.opening = Promise.resolve().then(() => this.open(entry, previous));

    return entry;
  }

  // A write `saveDelay` after the last change, but no later than
  // `saveMaxDelay` after the first unsaved one.
  private planSave(entry: RoomEntry): void {
    if (entry.isClosed) {
      return;
    }

    if (entry.saveTimer !== null) {
      clearTimeout(entry.saveTimer);
    }

    const deadline =
      (entry.firstUnsavedAt ?? Date.now()) + this.timing.saveMaxDelay;
    const delay = Math.max(
      0,
      Math.min(this.timing.saveDelay, deadline - Date.now()),
    );

    entry.saveTimer = setTimeout(() => {
      entry.saveTimer = null;
      void this.flush(entry);
    }, delay);
  }

  // The room for the stored document, from its state or, for a document no
  // room has written yet, from its content; null when the user cannot
  // reach the document. Nothing is written: the Y.Doc built from content
  // stays in memory until the first accepted change (getSeedClientId keeps
  // a rebuild the same).
  private rememberAccessChange({
    documentId,
    role,
    userId,
  }: DocumentAccessChange & { role: DocumentRoleValue | null }): void {
    const now = this.now();
    const key = `${documentId}:${userId}`;

    // Oldest first: a Map keeps insertion order, and every change is
    // inserted anew at the end (a repeated key is deleted first), on a
    // clock that never goes back. The first change still remembered ends
    // the sweep.
    for (const [oldKey, change] of this.accessChanges) {
      if (now - change.at <= ACCESS_CHANGE_MEMORY) {
        break;
      }

      this.accessChanges.delete(oldKey);
    }

    this.accessChanges.delete(key);
    this.accessChanges.set(key, { at: now, role });
  }

  private startSessionChecks(): void {
    if (this.sessionCheckTimer !== null) {
      return;
    }

    this.sessionCheckTimer = setInterval(() => {
      void this.checkSessions();
    }, this.timing.sessionCheckInterval);
    // A timer alone keeps no process (a test run) alive.
    this.sessionCheckTimer.unref();
  }

  private stopSessionChecks(): void {
    if (this.sessionCheckTimer !== null) {
      clearInterval(this.sessionCheckTimer);
      this.sessionCheckTimer = null;
    }
  }

  private async readRoom(
    entry: RoomEntry,
    userId: string,
  ): Promise<ICollaborationRoom | null> {
    const stored =
      await this.documentRepository.findAccessibleCollaborationState({
        id: entry.documentId,
        userId,
      });

    if (stored === null) {
      return null;
    }

    const room = entry.protocol.createRoom({
      content: stored.content,
      documentId: entry.documentId,
      onChange: () => {
        this.markChanged(entry);
      },
      state: stored.state,
      version: stored.version,
    });

    entry.initialVersion = stored.state === null ? stored.version : null;
    entry.generation = stored.generation;

    return room;
  }

  private async save(entry: RoomEntry): Promise<void> {
    if (entry.saveTimer !== null) {
      clearTimeout(entry.saveTimer);
      entry.saveTimer = null;
    }

    const { changedAt, generation, initialVersion, room } = entry;

    if (
      !entry.isDirty ||
      entry.isDetached ||
      room === null ||
      changedAt === null ||
      generation === null
    ) {
      return;
    }

    entry.isDirty = false;
    entry.firstUnsavedAt = null;

    try {
      // Inside the try: the room sanitizes its content when read
      // (getContent), and a throw there must be logged and retried like a
      // failed write, not lose the room's changes (review of PR #49).
      const content = room.getContent();
      const state = room.getState();

      // The room refuses changes past the limit, so this only guards it.
      if (state !== null && state.length > this.limits.maxStateBytes) {
        console.error("Collaboration room state is past its limit");
        void this.close(entry, CollaborationCloseCode.DOCUMENT_TOO_LARGE, true);

        return;
      }

      const title = getDocumentTitle({
        content,
        fallback: DEFAULT_DOCUMENT_TITLE,
      });
      const { searchText, searchTextHash } = getDocumentSearchFields({
        content,
        title,
      });
      const result = await this.documentRepository.saveCollaborationState({
        id: entry.documentId,
        initialVersion,
        ensureBaseline: !entry.isHistoryReady,
        generation,
        state,
        content,
        excerpt: getDocumentExcerpt(content),
        search: {
          isWritten: entry.savedSearchTextHash === searchTextHash,
          searchText,
          searchTextHash,
        },
        title,
        updatedAt: changedAt,
      });

      // Not awaited below: close() waits for this write.
      if (result === "missing") {
        entry.isDirty = false;
        void this.close(entry, CollaborationCloseCode.DOCUMENT_DELETED, true);

        return;
      }

      // The document was restored (or otherwise moved to another
      // generation) after this room was built: nothing of it is written,
      // and it is not saved again.
      if (result === "stale") {
        entry.isDirty = false;
        void this.close(entry, CollaborationCloseCode.GENERATION_CHANGED, true);

        return;
      }

      // Something else wrote the row after the room read it: its version
      // wins, and the room, built from older content, closes unwritten. A
      // Reload opens the stored document.
      if (result === "conflict") {
        entry.isDirty = false;
        void this.close(entry, CollaborationCloseCode.PROTOCOL_CONFLICT, true);

        return;
      }

      entry.initialVersion = null;
      entry.isHistoryReady = true;
      entry.savedSearchTextHash = searchTextHash;
      entry.savedChangeAt = changedAt;
    } catch (error: unknown) {
      // The log line carries no document text (toSafeLogEntry). The changes
      // stay in the room and the next write retries them.
      console.error(
        "Collaboration room could not write",
        toSafeLogEntry(error),
      );
      entry.isDirty = true;
      entry.firstUnsavedAt ??= Date.now();
      this.planSave(entry);
    }
  }

  private async recoverClosedRooms(): Promise<void> {
    await Promise.all(
      [...this.failedClosures.keys()].map((id) => this.recoverClosedRoom(id)),
    );
  }

  private async recoverClosedRoom(id: string): Promise<void> {
    const pending = this.recoveringClosures.get(id);
    if (pending !== undefined) {
      await pending;
      return;
    }
    const entry = this.failedClosures.get(id);
    if (entry === undefined) return;
    const recovery = this.flush(entry).then(() => {
      if (!entry.isDirty && this.failedClosures.get(id) === entry)
        this.destroyClosedRoom(entry);
    });
    this.recoveringClosures.set(id, recovery);
    try {
      await recovery;
    } finally {
      if (this.recoveringClosures.get(id) === recovery)
        this.recoveringClosures.delete(id);
    }
  }
}

export { CollaborationRoomRegistry };
