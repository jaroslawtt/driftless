import {
  CollaborationCloseCode,
  DEFAULT_DOCUMENT_TITLE,
  getDocumentExcerpt,
  getDocumentTitle,
} from "@shared/index";
import {
  type ICollaborationConnection,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";
import { type CollaborationRoomTiming } from "../../types/types";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import {
  type DocumentRepository,
  type ILiveDocumentSource,
  type LiveDocumentObject,
} from "~/packages/documents/documents";

type Timer = ReturnType<typeof setTimeout>;

type Constructor = {
  documentRepository: Pick<
    DocumentRepository,
    | "findAccessibleCollaborationState"
    | "initCollaborationState"
    | "saveCollaborationState"
  >;
  protocols: readonly ICollaborationProtocol[];
  timing: CollaborationRoomTiming;
};

type JoinParameters = {
  documentId: string;
  protocol: string;
};

// One document's room and everything the registry tracks around it.
type RoomEntry = {
  // The last change the room accepted, and the one the last write carried:
  // while they differ, the room is ahead of the row.
  changedAt: Date | null;
  closeTimer: null | Timer;
  connections: Set<ICollaborationConnection>;
  documentId: string;
  // When the oldest change not yet written was accepted (Date.now()).
  firstUnsavedAt: null | number;
  isClosed: boolean;
  isDirty: boolean;
  opening: Promise<void>;
  // Messages that came before the room was open, per connection, in order.
  pending: Map<ICollaborationConnection, Uint8Array[]>;
  protocol: ICollaborationProtocol;
  room: ICollaborationRoom | null;
  saveTimer: null | Timer;
  savedChangeAt: Date | null;
  // Writes of one room run one after another.
  saving: Promise<void>;
};

// Close code for a room that could not be opened for a reason of the
// server's own (a database error): the client reconnects.
const INTERNAL_ERROR_CLOSE_CODE = 1011;

// The rooms of this process, one per document whatever the protocol
// (ADR-0010, decision 2). The registry opens a room for a document's first
// connection, with one opening per document however many connect at once,
// builds the Y.Doc of a document saved before Yjs once (decision 6), plans
// its writes (decision 5), closes it `closeDelay` after its last connection
// left, and answers GET /documents/:id for an open room (decision 7). A
// connection to a document open in another protocol is closed with
// PROTOCOL_CONFLICT.
class CollaborationRoomRegistry implements ILiveDocumentSource {
  private readonly closing = new Map<string, Promise<void>>();

  private readonly connectionEntries = new Map<
    ICollaborationConnection,
    RoomEntry
  >();

  private readonly documentRepository: Constructor["documentRepository"];

  private readonly entries = new Map<string, RoomEntry>();

  private readonly protocols: ReadonlyMap<string, ICollaborationProtocol>;

  private readonly timing: CollaborationRoomTiming;

  public constructor({ documentRepository, protocols, timing }: Constructor) {
    this.documentRepository = documentRepository;
    this.protocols = new Map(
      protocols.map((protocol) => [protocol.name, protocol]),
    );
    this.timing = timing;
  }

  // Every room is written and closed, its connections with `code`: on
  // SIGTERM and SIGINT (SERVER_RESTART, so clients reconnect to the next
  // process), and between tests.
  public async closeAll(
    code: number = CollaborationCloseCode.SERVER_RESTART,
  ): Promise<void> {
    await Promise.all(
      [...this.entries.values()].map((entry) => this.close(entry, code)),
    );
    await Promise.all(this.closing.values());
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

  // Whether a protocol of this name exists: the upgrade answers 404
  // otherwise.
  public hasProtocol(name: string): boolean {
    return this.protocols.has(name);
  }

  public join(
    connection: ICollaborationConnection,
    { documentId, protocol: name }: JoinParameters,
  ): void {
    const protocol = this.protocols.get(name);

    if (protocol === undefined) {
      connection.close(INTERNAL_ERROR_CLOSE_CODE);

      return;
    }

    const existing = this.entries.get(documentId);

    if (existing !== undefined && existing.protocol !== protocol) {
      connection.close(CollaborationCloseCode.PROTOCOL_CONFLICT);

      return;
    }

    const entry =
      existing ??
      this.openEntry({ documentId, protocol, userId: connection.userId });

    if (entry.closeTimer !== null) {
      clearTimeout(entry.closeTimer);
      entry.closeTimer = null;
    }

    entry.connections.add(connection);
    this.connectionEntries.set(connection, entry);

    if (entry.room === null) {
      entry.pending.set(connection, []);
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

    if (entry === undefined) {
      return;
    }

    if (entry.room === null) {
      entry.pending.get(connection)?.push(message);

      return;
    }

    entry.room.message(connection, message);
  }

  // Writes the room, if it has changes, and destroys it; its connections
  // are closed with `code` first, so no change comes after the last write.
  private async close(entry: RoomEntry, code?: number): Promise<void> {
    if (entry.isClosed) {
      return;
    }

    entry.isClosed = true;
    this.forget(entry);

    for (const connection of [...entry.connections]) {
      if (code !== undefined) {
        connection.close(code);
      }
    }

    const closed = (async (): Promise<void> => {
      await entry.opening;
      await this.flush(entry);
      entry.room?.destroy();
    })();

    this.closing.set(entry.documentId, closed);
    await closed;

    if (this.closing.get(entry.documentId) === closed) {
      this.closing.delete(entry.documentId);
    }
  }

  // The room could not open: every connection is closed with `code`.
  private fail(entry: RoomEntry, code: number): void {
    entry.isClosed = true;
    this.forget(entry);

    for (const connection of [...entry.connections]) {
      connection.close(code);
    }
  }

  private flush(entry: RoomEntry): Promise<void> {
    entry.saving = entry.saving.then(() => this.save(entry));

    return entry.saving;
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

  private markChanged(entry: RoomEntry): void {
    const now = Date.now();

    entry.isDirty = true;
    entry.changedAt = new Date(now);
    entry.firstUnsavedAt ??= now;
    this.planSave(entry);
  }

  private async open(entry: RoomEntry, userId: string): Promise<void> {
    try {
      // A room of this document still closing writes first.
      await this.closing.get(entry.documentId);

      const room = await this.readRoom(entry, userId);

      if (room === null) {
        this.fail(entry, CollaborationCloseCode.DOCUMENT_DELETED);

        return;
      }

      if (entry.isClosed) {
        room.destroy();

        return;
      }

      entry.room = room;

      for (const connection of entry.connections) {
        room.join(connection);

        for (const message of entry.pending.get(connection) ?? []) {
          room.message(connection, message);
        }
      }

      entry.pending.clear();
    } catch (error: unknown) {
      console.error("Collaboration room could not open", toSafeLogEntry(error));
      this.fail(entry, INTERNAL_ERROR_CLOSE_CODE);
    }
  }

  private openEntry({
    documentId,
    protocol,
    userId,
  }: {
    documentId: string;
    protocol: ICollaborationProtocol;
    userId: string;
  }): RoomEntry {
    const entry: RoomEntry = {
      changedAt: null,
      closeTimer: null,
      connections: new Set(),
      documentId,
      firstUnsavedAt: null,
      isClosed: false,
      isDirty: false,
      opening: Promise.resolve(),
      pending: new Map(),
      protocol,
      room: null,
      saveTimer: null,
      savedChangeAt: null,
      saving: Promise.resolve(),
    };

    this.entries.set(documentId, entry);
    entry.opening = this.open(entry, userId);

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

  // The room for the stored document: from its state, or, for a document
  // never opened in a room, built from its content and its state written
  // while there is none (one opening per document in this process, so two
  // first connections build one Y.Doc). null when the document is gone or
  // the caller lost access.
  private async readRoom(
    entry: RoomEntry,
    userId: string,
  ): Promise<ICollaborationRoom | null> {
    const accessed = { id: entry.documentId, userId };
    const stored =
      await this.documentRepository.findAccessibleCollaborationState(accessed);

    if (stored === null) {
      return null;
    }

    const create = (found: NonNullable<typeof stored>): ICollaborationRoom => {
      return entry.protocol.createRoom({
        content: found.content,
        onChange: () => {
          this.markChanged(entry);
        },
        state: found.state,
      });
    };

    const room = create(stored);
    const state = stored.state === null ? room.getState() : null;

    if (
      state === null ||
      (await this.documentRepository.initCollaborationState({
        id: entry.documentId,
        state,
      }))
    ) {
      return room;
    }

    // Someone else wrote a state first (another process): open from it.
    room.destroy();

    const again =
      await this.documentRepository.findAccessibleCollaborationState(accessed);

    return again === null ? null : create(again);
  }

  private async save(entry: RoomEntry): Promise<void> {
    if (entry.saveTimer !== null) {
      clearTimeout(entry.saveTimer);
      entry.saveTimer = null;
    }

    const { changedAt, room } = entry;

    if (!entry.isDirty || room === null) {
      return;
    }

    entry.isDirty = false;
    entry.firstUnsavedAt = null;

    const content = room.getContent();

    try {
      const isFound = await this.documentRepository.saveCollaborationState({
        id: entry.documentId,
        state: room.getState(),
        content,
        excerpt: getDocumentExcerpt(content),
        title: getDocumentTitle({ content, fallback: DEFAULT_DOCUMENT_TITLE }),
      });

      if (!isFound) {
        // Not awaited: close() waits for this write.
        void this.close(entry, CollaborationCloseCode.DOCUMENT_DELETED);

        return;
      }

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
}

export { CollaborationRoomRegistry };
