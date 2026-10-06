import {
  applyDocumentContentRepairs,
  COLLABORATION_FRAGMENT_NAME,
  CollaborationCloseCode,
  CollaborationYjsMessageType,
  DocumentAccess,
  type DocumentAccessValue,
  type DocumentContent,
  type DocumentContentPayload,
  type DocumentContentRepair,
  documentContentToYXmlFragment,
  DocumentNodeType,
  sanitizeDocumentContent,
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
import { checkYjsDocument, getSeedClientId } from "./libs/helpers/helpers";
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
  // The awareness client ids this connection announced, removed for the
  // others when it leaves.
  clientIds: Set<number>;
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

// How much an update may grow the encoded state, at most, as the size
// estimate assumes it. Not a bound Yjs gives: a deletion in the middle of a
// run splits a struct, and the state grows by more than the update (2000
// point deletions: a 22 KB update, 41 KB of state). The estimate also gives
// way to an exact measure every STATE_MEASURE_EVERY accepted updates.
const STATE_GROWTH_FACTOR = 4;

const STATE_MEASURE_EVERY = 50;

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

const copyDoc = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();

  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));

  return copy;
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
// everyone. A viewer's changes are dropped unread; a viewer still asks for
// what it lacks and has presence.
class YjsRoom implements ICollaborationRoom {
  private readonly awareness: awarenessProtocol.Awareness;

  private content: DocumentContent;

  private readonly doc = new Y.Doc();

  // Bytes accepted since stateBytes was measured, and how many updates. The
  // whole state is encoded again only when STATE_GROWTH_FACTOR times the
  // bytes could pass the limit, or every STATE_MEASURE_EVERY updates.
  private growth = 0;

  private growthUpdates = 0;

  private readonly keepAlive: ReturnType<typeof setInterval>;

  private readonly limits: YjsRoomLimits;

  private readonly members = new Map<ICollaborationConnection, Member>();

  private readonly onChange: () => void;

  private stateBytes: number;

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

    this.content = sanitizeDocumentContent(checked.content);
    this.stateBytes = Y.encodeStateAsUpdate(this.doc).length;
    this.trial = copyDoc(this.doc);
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
    return this.content;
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
      clientIds: new Set(),
      deferredAwareness: null,
      hasAskedState: false,
      hasSentState: false,
      isClosed: false,
      lastAwarenessQueryAt: Number.NEGATIVE_INFINITY,
      queue: [],
      queuedBytes: 0,
      role: connection.role,
      syncBucket: new TokenBucket(this.limits.syncRate),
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

    if (member !== undefined && member.clientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        [...member.clientIds],
        null,
      );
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

    try {
      Y.applyUpdate(this.trial, update);

      if (this.isOverStateLimit(update.length)) {
        closeCode = CollaborationCloseCode.DOCUMENT_TOO_LARGE;
      } else {
        accepted = this.checkTrial();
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
      this.growth += accepted.repair.length;
    }

    this.doc.off("update", markChanged);

    connection.send(
      encodeMessage((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.ACK);
        encoding.writeVarUint8Array(encoder, Y.encodeStateVector(this.doc));
      }),
    );

    if (isChanged) {
      this.content = sanitizeDocumentContent(accepted.content);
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

  // Presence goes to every other connection (checking clientID and `user`
  // is ticket collaboration/04). Its author already has it; the keep-alive
  // keeps a lone client's connection open.
  private readonly handleAwarenessUpdate = (
    { added, removed, updated }: AwarenessChanges,
    origin: unknown,
  ): void => {
    const connection = this.findConnection(origin);
    const member =
      connection === null ? undefined : this.members.get(connection);

    if (member !== undefined) {
      for (const clientId of added) {
        member.clientIds.add(clientId);
      }

      for (const clientId of removed) {
        member.clientIds.delete(clientId);
      }
    }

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

  // Whether the trial, with an update of `updateBytes` just applied, is past
  // maxStateBytes. Measured exactly only when the estimate could be.
  private isOverStateLimit(updateBytes: number): boolean {
    const growth = this.growth + updateBytes;

    if (
      this.stateBytes + STATE_GROWTH_FACTOR * growth <=
        this.limits.maxStateBytes &&
      this.growthUpdates + 1 < STATE_MEASURE_EVERY
    ) {
      this.growth = growth;
      this.growthUpdates += 1;

      return false;
    }

    const exact = Y.encodeStateAsUpdate(this.trial).length;

    if (exact > this.limits.maxStateBytes) {
      return true;
    }

    this.stateBytes = exact;
    this.growth = 0;
    this.growthUpdates = 0;

    return false;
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
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, connection);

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

    // A viewer's editor is read-only (ADR-0008), so its changes come only
    // from a changed client: dropped, neither applied nor sent on.
    if (member.role === DocumentAccess.VIEWER) {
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
