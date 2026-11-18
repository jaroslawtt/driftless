import {
  applyDocumentContentRepairs,
  checkYjsDocument,
  COLLABORATION_FRAGMENT_NAME,
  CollaborationCloseCode,
  type CollaborationCommentNotice,
  type CollaborationUser,
  CollaborationYjsMessageType,
  DocumentAccess,
  type DocumentAccessValue,
  type DocumentContent,
  type DocumentContentPayload,
  type DocumentContentRepair,
  documentContentToYXmlFragment,
  DocumentNodeType,
  getPresenceColor,
  sanitizeDocumentContent,
  UserValidationRule,
} from "@shared/index";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { CollaborationRoomUnreadableError } from "../../exceptions/exceptions";
import {
  type CreateRoomParameters,
  type ICollaborationConnection,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";
import { TokenBucket } from "../websocket/websocket";
import { getSeedClientId, getStateGrowthBound } from "./libs/helpers/helpers";
import { type YjsRoomLimits } from "./libs/types/types";

type AwarenessChanges = {
  added: number[];
  removed: number[];
  updated: number[];
};

type Member = {
  awarenessBucket: TokenBucket;
  // The latest presence message past the bucket, applied when a token
  // comes back; older ones are dropped.
  awarenessTimer: null | ReturnType<typeof setTimeout>;
  // The awareness client id the connection's first presence message named
  // (ADR-0010, decision 14): the only one it may speak for, removed for the
  // others when it leaves. Null until that message.
  clientId: null | number;
  deferredAwareness: null | Uint8Array;
  // Its one sync step 1 was answered: a second costs a whole-document
  // encoding again and is ignored.
  hasAskedState: boolean;
  // Its first sync step 2 (all it has that the room lacks) came. Updates
  // before it are held: they may build on that state, and applied first
  // they would wait for missing structs.
  hasSentState: boolean;
  isClosed: boolean;
  lastAwarenessQueryAt: number;
  queue: Uint8Array[];
  queuedBytes: number;
  role: DocumentAccessValue;
  syncBucket: TokenBucket;
  // Who presence says this is: written into every state it sends.
  user: CollaborationUser;
};

type AcceptedChange = {
  content: DocumentContentPayload;
  // The server's repair, as a Y update, or null when none was needed.
  repair: null | Uint8Array;
};

// The origin of the server's own repairs: not a connection, so every
// connection gets them, the author of the change included.
const REPAIR_ORIGIN = Symbol("collaboration-repair");

const EMPTY_AWARENESS_UPDATE = new Uint8Array([0]);

type PresenceEntry = {
  clientId: number;
  state: unknown;
};

// The entries of an awareness update (y-protocols' format: a count, then a
// client id, a clock and the state as JSON for each); null when the bytes
// or the JSON cannot be read. The clocks are the client's and not kept: the
// room numbers states itself.
const readPresenceEntries = (update: Uint8Array): null | PresenceEntry[] => {
  try {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const entries: PresenceEntry[] = [];

    for (let index = 0; index < count; index += 1) {
      const clientId = decoding.readVarUint(decoder);

      decoding.readVarUint(decoder);
      entries.push({
        clientId,
        state: JSON.parse(decoding.readVarString(decoder)) as unknown,
      });
    }

    return entries;
  } catch {
    return null;
  }
};

// The name presence shows, at most FULL_NAME_MAX_LENGTH UTF-16 units (the
// limit sign-up and the presence schema hold); a name stored before that
// limit is cut, never between the halves of a surrogate pair. Presence
// sends it in every message, after the inbound size check.
const getPresenceName = (fullName: string): string => {
  const name = fullName.slice(0, UserValidationRule.FULL_NAME_MAX_LENGTH);
  const last = name.charCodeAt(name.length - 1);

  return last >= 0xd8_00 && last <= 0xdb_ff ? name.slice(0, -1) : name;
};

const isPresenceState = (
  state: unknown,
): state is null | Record<string, unknown> => {
  return state === null || (typeof state === "object" && !Array.isArray(state));
};

// The document with an empty paragraph at its end when its last block is
// something else, as StarterKit's TrailingNode (and addTrailingParagraph in
// the frontend) keeps it. Stored in the Y.Doc itself: otherwise every
// client's TrailingNode would add its own on the first edit, and the merged
// document would end with one empty paragraph per client (ADR-0010,
// "Контекст" and decision 6).
const withTrailingParagraph = (content: DocumentContent): DocumentContent => {
  const lastBlock = content.content.at(-1);

  return lastBlock?.type === DocumentNodeType.PARAGRAPH
    ? content
    : {
        ...content,
        content: [...content.content, { type: DocumentNodeType.PARAGRAPH }],
      };
};

const getRandomClientId = (): number => {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
};

const getDocFromState = (state: Uint8Array): Y.Doc => {
  const copy = new Y.Doc();

  Y.applyUpdate(copy, state);

  return copy;
};

const copyDoc = (doc: Y.Doc): Y.Doc => {
  return getDocFromState(Y.encodeStateAsUpdate(doc));
};

// Whether `update` holds nothing `doc` lacks: no struct past its state and
// no deletion it has not applied. The cheap checks come first: a snapshot
// of the document walks every struct, so it is built only for an update
// that carries a delete set (a viewer's sync step 2 carries the whole one
// back) and no new struct.
const hasNothingNew = (doc: Y.Doc, update: Uint8Array): boolean => {
  const { ds, structs } = Y.decodeUpdate(update);

  const hasNewStruct = structs.some(
    (struct) =>
      Y.getState(doc.store, struct.id.client) < struct.id.clock + struct.length,
  );

  if (hasNewStruct) {
    return false;
  }

  return (
    ds.clients.size === 0 || Y.snapshotContainsUpdate(Y.snapshot(doc), update)
  );
};

const encodeMessage = (write: (encoder: encoding.Encoder) => void) => {
  const encoder = encoding.createEncoder();

  write(encoder);

  return encoding.toUint8Array(encoder);
};

// The repairs applied to `doc` in one transaction, as the Y update they
// made; null when a repair does not fit the document.
const applyRepairs = (
  doc: Y.Doc,
  repairs: readonly DocumentContentRepair[],
): null | Uint8Array => {
  const updates: Uint8Array[] = [];
  const collect = (update: Uint8Array): void => {
    updates.push(update);
  };
  let isApplied = false;

  doc.on("update", collect);
  doc.transact(() => {
    isApplied = applyDocumentContentRepairs(
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      repairs,
    );
  }, REPAIR_ORIGIN);
  doc.off("update", collect);

  return isApplied ? Y.mergeUpdates(updates) : null;
};

// One document's room in y-websocket's format (ADR-0010, decisions 2, 4 and
// 8, «Уточнение 2026-10-06»). The room holds the document's Y.Doc and a
// trial copy kept equal to it. A change from an owner or an editor goes to
// the copy first and is checked (checkYjsDocument). One that breaks a rule
// no merge breaks is dropped, the copy rebuilt from the Y.Doc, and its
// author closed with INVALID_CHANGE (DOCUMENT_TOO_LARGE past the state
// limit). One that passes reaches the Y.Doc, the other connections and, as
// an ack with the server's state vector, its author; when the merge left
// the structure invalid, the server's repair follows as its own Y update to
// everyone. A viewer's change is never applied: one that holds anything the
// room lacks closes the viewer with ROLE_CHANGED. A viewer still asks for
// what it lacks and has presence.
class YjsRoom implements ICollaborationRoom {
  private readonly awareness: awarenessProtocol.Awareness;

  // The content as the last accepted change left it, checked; sanitized
  // only when read (getContent), not on every keystroke.
  private checkedContent: DocumentContentPayload;

  private readonly doc = new Y.Doc();

  private readonly keepAlive: ReturnType<typeof setInterval>;

  private readonly limits: YjsRoomLimits;

  private readonly members = new Map<ICollaborationConnection, Member>();

  // The user each presence client id was pinned for, for the room's life:
  // an id stays its user's while they reconnect (ADR-0010, decision 14).
  private readonly presenceOwners = new Map<number, string>();

  private readonly onChange: () => void;

  private hasWarnedOfLongNotice = false;

  private sanitizedContent: DocumentContent | null = null;

  // An upper bound on the size of Y.encodeStateAsUpdate of the document:
  // exact after each measurement, then raised by getStateGrowthBound of
  // every accepted change and its repair (ticket collaboration-debt/04).
  private stateBound: number;

  private trial: Y.Doc;

  public constructor(
    { content, documentId, onChange, state, version }: CreateRoomParameters,
    limits: YjsRoomLimits,
  ) {
    this.limits = limits;
    this.onChange = onChange;

    if (state === null) {
      // The same structs every time this content is built (getSeedClientId);
      // the room's own later changes get an id of their own.
      this.doc.clientID = getSeedClientId({ documentId, version });
      documentContentToYXmlFragment(
        withTrailingParagraph(content),
        this.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      );
      this.doc.clientID = getRandomClientId();
    } else {
      Y.applyUpdate(this.doc, state);
    }

    // A stored state is as the room checked and repaired it, so repairs
    // here are not expected; applied anyway, they cost nothing.
    const checked = checkYjsDocument(this.doc);

    if (
      checked === null ||
      (checked.repairs.length > 0 &&
        applyRepairs(this.doc, checked.repairs) === null)
    ) {
      this.doc.destroy();

      throw new CollaborationRoomUnreadableError();
    }

    const initialState = Y.encodeStateAsUpdate(this.doc);

    this.checkedContent = checked.content;
    this.stateBound = initialState.length;
    this.trial = getDocFromState(initialState);
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The server has no presence of its own.
    this.awareness.setLocalState(null);
    this.awareness.on("update", this.handleAwarenessUpdate);
    this.doc.on("update", this.handleDocumentUpdate);
    this.keepAlive = setInterval(() => {
      this.broadcast(this.encodeAwarenessMessage(EMPTY_AWARENESS_UPDATE));
    }, limits.keepAliveInterval);
  }

  public destroy(): void {
    clearInterval(this.keepAlive);

    for (const member of this.members.values()) {
      this.clearAwarenessTimer(member);
    }

    this.awareness.destroy();
    this.doc.destroy();
    this.trial.destroy();
    this.members.clear();
  }

  public getContent(): DocumentContent {
    this.sanitizedContent ??= sanitizeDocumentContent(this.checkedContent);

    return this.sanitizedContent;
  }

  public getState(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  // Sync step 1 to the newcomer, so it sends what the room lacks, and the
  // presence of everyone already here.
  public join(connection: ICollaborationConnection): void {
    this.members.set(connection, {
      awarenessBucket: new TokenBucket(this.limits.awarenessRate),
      awarenessTimer: null,
      clientId: null,
      deferredAwareness: null,
      hasAskedState: false,
      hasSentState: false,
      isClosed: false,
      lastAwarenessQueryAt: Number.NEGATIVE_INFINITY,
      queue: [],
      queuedBytes: 0,
      role: connection.role,
      syncBucket: new TokenBucket(this.limits.syncRate),
      user: {
        id: connection.userId,
        name: getPresenceName(connection.userName),
        color: getPresenceColor(connection.userId),
        // The ticket's, as the name (ADR-0024, decision 10): whatever a
        // client writes into its own state is replaced by this.
        avatarVersion: connection.avatarVersion ?? null,
      },
    });

    connection.send(
      encodeMessage((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
        syncProtocol.writeSyncStep1(encoder, this.doc);
      }),
    );

    const clientIds = [...this.awareness.getStates().keys()];

    if (clientIds.length > 0) {
      connection.send(
        this.encodeAwarenessMessage(
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, clientIds),
        ),
      );
    }
  }

  public leave(connection: ICollaborationConnection): void {
    const member = this.members.get(connection);

    this.members.delete(connection);

    if (member !== undefined) {
      this.clearAwarenessTimer(member);
    }

    // At once, not after the 30 s a silent state takes to go stale.
    const clientId = member?.clientId ?? null;

    if (clientId !== null && this.awareness.getStates().has(clientId)) {
      awarenessProtocol.removeAwarenessStates(this.awareness, [clientId], null);
    }
  }

  public message(
    connection: ICollaborationConnection,
    message: Uint8Array,
  ): void {
    const member = this.members.get(connection);

    if (member === undefined || member.isClosed) {
      return;
    }

    try {
      const decoder = decoding.createDecoder(message);
      const type = decoding.readVarUint(decoder);

      switch (type) {
        case CollaborationYjsMessageType.SYNC: {
          if (!member.syncBucket.take(1)) {
            this.close(connection, CollaborationCloseCode.RATE_LIMITED);
            break;
          }

          this.readSync({ connection, decoder, member });
          break;
        }

        case CollaborationYjsMessageType.AWARENESS: {
          const update = decoding.readVarUint8Array(decoder);

          if (update.length > this.limits.maxAwarenessBytes) {
            this.close(connection, CollaborationCloseCode.DOCUMENT_TOO_LARGE);
            break;
          }

          this.receiveAwareness({ connection, member, update });
          break;
        }

        case CollaborationYjsMessageType.QUERY_AWARENESS: {
          const now = Date.now();

          // Each answer encodes everyone's presence: at most one per
          // interval, the rest ignored.
          if (
            now - member.lastAwarenessQueryAt >=
            this.limits.queryAwarenessInterval
          ) {
            member.lastAwarenessQueryAt = now;
            connection.send(
              this.encodeAwarenessMessage(
                awarenessProtocol.encodeAwarenessUpdate(this.awareness, [
                  ...this.awareness.getStates().keys(),
                ]),
              ),
            );
          }

          break;
        }

        // Types the room does not speak (y-websocket's auth among them) are
        // ignored, as y-websocket's own server does.
        default: {
          break;
        }
      }
    } catch {
      // A message that cannot be read (cut short, a wrong varuint).
      this.close(connection, CollaborationCloseCode.INVALID_CHANGE);
    }
  }

  public announceComment(notice: CollaborationCommentNotice): void {
    const message = encodeMessage((encoder) => {
      encoding.writeVarUint(encoder, CollaborationYjsMessageType.COMMENTS);
      encoding.writeVarString(encoder, notice.threadId);
      encoding.writeVarUint(encoder, notice.version);
      encoding.writeVarUint(encoder, notice.deleted ? 1 : 0);
    });

    if (message.length > this.limits.maxCommentNoticeBytes) {
      if (!this.hasWarnedOfLongNotice) {
        this.hasWarnedOfLongNotice = true;
        // Lengths only: nothing of the thread.
        console.warn("Comment notice not sent: too long", {
          bytes: message.length,
          limit: this.limits.maxCommentNoticeBytes,
        });
      }

      return;
    }

    for (const [connection, member] of this.members) {
      if (!member.isClosed) {
        connection.send(message);
      }
    }
  }

  public setRole(
    connection: ICollaborationConnection,
    role: DocumentAccessValue,
  ): void {
    const member = this.members.get(connection);

    if (member !== undefined) {
      member.role = role;
    }
  }

  // The change checked on the trial copy, the copy repaired when the merge
  // calls for it; null when refused (the copy is then rebuilt).
  private acceptOnTrial(
    connection: ICollaborationConnection,
    update: Uint8Array,
  ): AcceptedChange | null {
    let closeCode: number = CollaborationCloseCode.INVALID_CHANGE;
    let accepted: AcceptedChange | null = null;
    // Delete ranges the trial's transactions (the change and its repair)
    // really made, the recursive deletion of a type's descendants
    // included: what an update's bytes cannot bound.
    let deletedRanges = 0;
    const countDeletions = (transaction: Y.Transaction): void => {
      for (const ranges of transaction.deleteSet.clients.values()) {
        deletedRanges += ranges.length;
      }
    };

    try {
      this.trial.on("afterTransaction", countDeletions);
      Y.applyUpdate(this.trial, update);
      accepted = this.checkTrial();
      this.trial.off("afterTransaction", countDeletions);

      const stateBound =
        accepted === null
          ? null
          : this.getStateBound({
              deletedRanges,
              repair: accepted.repair,
              update,
            });

      if (accepted !== null && stateBound === null) {
        accepted = null;
        closeCode = CollaborationCloseCode.DOCUMENT_TOO_LARGE;
      }

      // The change reaches the Y.Doc right after (applyChecked): the trial
      // and the Y.Doc stay equal, and so does the bound.
      if (stateBound !== null) {
        this.stateBound = stateBound;
      }
    } catch {
      accepted = null;
    }

    if (accepted === null) {
      this.trial.destroy();
      this.trial = copyDoc(this.doc);
      this.close(connection, closeCode);
    }

    return accepted;
  }

  private applyChecked(
    connection: ICollaborationConnection,
    update: Uint8Array,
  ): void {
    const accepted = this.acceptOnTrial(connection, update);

    if (accepted === null) {
      return;
    }

    let isChanged = false;
    const markChanged = (): void => {
      isChanged = true;
    };

    this.doc.on("update", markChanged);
    // The connection is the origin: handleDocumentUpdate sends the change
    // to everyone but its author. The repair, from the server, goes to all.
    Y.applyUpdate(this.doc, update, connection);

    if (accepted.repair !== null) {
      Y.applyUpdate(this.doc, accepted.repair, REPAIR_ORIGIN);
    }

    this.doc.off("update", markChanged);

    connection.send(
      encodeMessage((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.ACK);
        encoding.writeVarUint8Array(encoder, Y.encodeStateVector(this.doc));
      }),
    );

    if (isChanged) {
      this.checkedContent = accepted.content;
      this.sanitizedContent = null;
      this.onChange();
    }
  }

  private broadcast(
    message: Uint8Array,
    except: ICollaborationConnection | null = null,
  ): void {
    for (const connection of this.members.keys()) {
      if (connection !== except) {
        connection.send(message);
      }
    }
  }

  private checkTrial(): AcceptedChange | null {
    const checked = checkYjsDocument(this.trial);

    if (checked === null || checked.repairs.length === 0) {
      return checked === null
        ? null
        : { content: checked.content, repair: null };
    }

    const repair = applyRepairs(this.trial, checked.repairs);
    // Checked again after the repair: it must leave nothing to repair.
    const repaired = repair === null ? null : checkYjsDocument(this.trial);

    if (repair === null || repaired === null || repaired.repairs.length > 0) {
      return null;
    }

    return { content: repaired.content, repair };
  }

  private clearAwarenessTimer(member: Member): void {
    if (member.awarenessTimer !== null) {
      clearTimeout(member.awarenessTimer);
      member.awarenessTimer = null;
    }

    member.deferredAwareness = null;
  }

  private close(connection: ICollaborationConnection, code: number): void {
    const member = this.members.get(connection);

    if (member !== undefined) {
      member.isClosed = true;
      member.queue = [];
    }

    connection.close(code);
  }

  private encodeAwarenessMessage(update: Uint8Array): Uint8Array {
    return encodeMessage((encoder) => {
      encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
      encoding.writeVarUint8Array(encoder, update);
    });
  }

  // Presence goes to every other connection, as the room vouched for it
  // (vouchPresence). Its author already has it; the keep-alive keeps a lone
  // client's connection open.
  private readonly handleAwarenessUpdate = (
    { added, removed, updated }: AwarenessChanges,
    origin: unknown,
  ): void => {
    const connection = this.findConnection(origin);

    this.broadcast(
      this.encodeAwarenessMessage(
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [
          ...added,
          ...updated,
          ...removed,
        ]),
      ),
      connection,
    );
  };

  private readonly handleDocumentUpdate = (
    update: Uint8Array,
    origin: unknown,
  ): void => {
    const message = encodeMessage((encoder) => {
      encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
      syncProtocol.writeUpdate(encoder, update);
    });

    this.broadcast(message, this.findConnection(origin));
  };

  private findConnection(origin: unknown): ICollaborationConnection | null {
    for (const connection of this.members.keys()) {
      if (connection === origin) {
        return connection;
      }
    }

    return null;
  }

  // The bound on the trial's state, with the change and its repair applied;
  // null when the state is past maxStateBytes. The update's bytes are no
  // estimate: a deletion in the middle of a run splits a struct (alternate
  // deletions: about six times the update), and deleting a type deletes
  // all its descendants, each a delete range of its own (review of PR #49:
  // 6 bytes grew the state by 300 KB). getStateGrowthBound charges the
  // update's bytes and the delete ranges the trial's transactions made
  // (see its comment for why that is an upper bound). While the summed
  // bound stays within the limit the state cannot be past it and is not
  // encoded; once it might be, the state is encoded and measured exactly,
  // which also resets the bound (ticket collaboration-debt/04: the
  // encoding was 25–60% of a change's cost, 2.4 ms on a 1 MB state, 16 ms
  // on 3.5 MB of deletion history).
  private getStateBound({
    deletedRanges,
    repair,
    update,
  }: {
    deletedRanges: number;
    repair: null | Uint8Array;
    update: Uint8Array;
  }): null | number {
    const estimate =
      this.stateBound +
      getStateGrowthBound({
        deletedRanges,
        updateBytes: update.length + (repair?.length ?? 0),
      });

    if (estimate <= this.limits.maxStateBytes) {
      return estimate;
    }

    const exact = Y.encodeStateAsUpdate(this.trial).length;

    return exact > this.limits.maxStateBytes ? null : exact;
  }

  // Presence within the connection's bucket is applied at once; past it,
  // only the latest message is kept and applied when a token comes back
  // (1 / rate seconds), so a burst of selection changes ends with the last
  // selection and costs at most `rate` broadcasts a second.
  private receiveAwareness({
    connection,
    member,
    update,
  }: {
    connection: ICollaborationConnection;
    member: Member;
    update: Uint8Array;
  }): void {
    if (member.awarenessBucket.take(1)) {
      member.deferredAwareness = null;

      const vouched = this.vouchPresence(connection, member, update);

      if (vouched === "unreadable") {
        this.close(connection, CollaborationCloseCode.INVALID_CHANGE);
      } else if (vouched !== null) {
        awarenessProtocol.applyAwarenessUpdate(
          this.awareness,
          vouched,
          connection,
        );
      }

      return;
    }

    member.deferredAwareness = update;

    if (member.awarenessTimer !== null) {
      return;
    }

    member.awarenessTimer = setTimeout(() => {
      member.awarenessTimer = null;

      const deferred = member.deferredAwareness;

      if (deferred !== null && this.members.get(connection) === member) {
        this.receiveAwareness({ connection, member, update: deferred });
      }
    }, 1000 / this.limits.awarenessRate.rate);
  }

  // Whether a connection's first presence message may pin this entry's
  // client id: a state, not a removal (a stock y-websocket client echoes the
  // removals it received), not the room's own id, and not an id pinned for
  // another user in this room's life — not even while that user reconnects.
  private canPin(
    connection: ICollaborationConnection,
    clientId: number,
    state: unknown,
  ): boolean {
    const owner = this.presenceOwners.get(clientId);

    return (
      state !== null &&
      isPresenceState(state) &&
      clientId !== this.awareness.clientID &&
      (owner === undefined || owner === connection.userId)
    );
  }

  // A connection's presence message as the room passes it on (ADR-0010,
  // decision 14), or null when nothing in it may pass:
  // - the first message with a state the connection may pin (canPin) pins
  //   that entry's client id for the connection, and for its user for the
  //   room's life; another connection of the same user hands it over (a new
  //   connection of the same tab);
  // - only the entry about the pinned id is kept: a client cannot move or
  //   remove someone else's cursor;
  // - `user` is the server's: the name from the database and the colour
  //   from the id, whatever the client wrote;
  // - the clock is the room's, one past the last it knew for that id: a
  //   new connection of the same tab starts its clock over, and its state
  //   would otherwise lose to the one its last connection left.
  // "unreadable" for bytes that are not an awareness update.
  private vouchPresence(
    connection: ICollaborationConnection,
    member: Member,
    update: Uint8Array,
  ): "unreadable" | null | Uint8Array {
    const entries = readPresenceEntries(update);

    if (entries === null) {
      return "unreadable";
    }

    if (member.clientId === null) {
      const pinned = entries.find(({ clientId, state }) => {
        return this.canPin(connection, clientId, state);
      });

      if (pinned === undefined) {
        return null;
      }

      // Another connection of the same user hands the id over (a new
      // connection of the same tab whose old one has not left yet).
      for (const other of this.members.values()) {
        if (other !== member && other.clientId === pinned.clientId) {
          other.clientId = null;
        }
      }

      member.clientId = pinned.clientId;
      this.presenceOwners.set(pinned.clientId, connection.userId);
    }

    const entry = entries.find(({ clientId }) => clientId === member.clientId);

    if (entry === undefined || !isPresenceState(entry.state)) {
      return null;
    }

    const clock = (this.awareness.meta.get(entry.clientId)?.clock ?? 0) + 1;

    return encodeMessage((encoder) => {
      encoding.writeVarUint(encoder, 1);
      encoding.writeVarUint(encoder, entry.clientId);
      encoding.writeVarUint(encoder, clock);
      encoding.writeVarString(
        encoder,
        JSON.stringify(
          entry.state === null ? null : { ...entry.state, user: member.user },
        ),
      );
    });
  }

  private readSync({
    connection,
    decoder,
    member,
  }: {
    connection: ICollaborationConnection;
    decoder: decoding.Decoder;
    member: Member;
  }): void {
    const syncType = decoding.readVarUint(decoder);

    if (syncType === syncProtocol.messageYjsSyncStep1) {
      const stateVector = decoding.readVarUint8Array(decoder);

      if (member.hasAskedState) {
        return;
      }

      member.hasAskedState = true;
      connection.send(
        encodeMessage((encoder) => {
          encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
          syncProtocol.writeSyncStep2(encoder, this.doc, stateVector);
        }),
      );

      return;
    }

    if (
      syncType !== syncProtocol.messageYjsSyncStep2 &&
      syncType !== syncProtocol.messageYjsUpdate
    ) {
      throw new Error("Unknown sync message type.");
    }

    const update = decoding.readVarUint8Array(decoder);

    // A viewer's editor is read-only (ADR-0008): a change from it comes
    // from a tab that still holds an editor (its role was lowered) or from a
    // changed client. Neither applied nor sent on, it closes the connection
    // with ROLE_CHANGED, so the tab takes a new ticket and learns its role
    // instead of waiting for an ack forever (ticket collaboration/05). A
    // message with nothing the room lacks stays harmless: a viewer's sync
    // step 2 carries the whole delete set back.
    if (member.role === DocumentAccess.VIEWER) {
      if (!hasNothingNew(this.doc, update)) {
        this.close(connection, CollaborationCloseCode.ROLE_CHANGED);
      }

      return;
    }

    if (member.hasSentState) {
      this.applyChecked(connection, update);

      return;
    }

    if (syncType === syncProtocol.messageYjsUpdate) {
      member.queuedBytes += update.length;

      if (member.queuedBytes > this.limits.maxQueuedBytes) {
        this.close(connection, CollaborationCloseCode.DOCUMENT_TOO_LARGE);

        return;
      }

      member.queue.push(update);

      return;
    }

    member.hasSentState = true;
    this.applyChecked(connection, update);

    for (const queued of member.queue.splice(0)) {
      if (member.isClosed) {
        break;
      }

      this.applyChecked(connection, queued);
    }

    member.queuedBytes = 0;
  }
}

export { YjsRoom };
