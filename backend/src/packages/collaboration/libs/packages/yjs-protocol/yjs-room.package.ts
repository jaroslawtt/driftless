import {
  COLLABORATION_FRAGMENT_NAME,
  CollaborationCloseCode,
  CollaborationYjsMessageType,
  DocumentAccess,
  type DocumentAccessValue,
  type DocumentContent,
  type DocumentContentPayload,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  DocumentNodeType,
  getLinkHref,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import {
  type CreateRoomParameters,
  type ICollaborationConnection,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";

type AwarenessChanges = {
  added: number[];
  removed: number[];
  updated: number[];
};

type Member = {
  // The awareness client ids this connection announced, removed for the
  // others when it leaves.
  clientIds: Set<number>;
  role: DocumentAccessValue;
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

const hasRefusedLink = (value: unknown): boolean => {
  const stack = [value];

  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (typeof node !== "object" || node === null) {
      continue;
    }

    if (
      "type" in node &&
      node.type === "link" &&
      "attrs" in node &&
      typeof node.attrs === "object" &&
      node.attrs !== null
    ) {
      const href = "href" in node.attrs ? node.attrs.href : null;

      if (typeof href !== "string" || getLinkHref(href) === null) {
        return true;
      }
    }

    stack.push(...Object.values(node));
  }

  return false;
};

// The checked content of a Y.Doc, or null when it fails the check a PATCH
// gets and more (ADR-0010, decision 8): only the document fragment, every
// node and attribute the shared schema allows, and no link getLinkHref
// refuses. sanitizeDocumentContent would only drop such a link; here the
// change carrying it is refused.
const readCheckedContent = (doc: Y.Doc): DocumentContentPayload | null => {
  for (const name of doc.share.keys()) {
    if (name !== COLLABORATION_FRAGMENT_NAME) {
      return null;
    }
  }

  const result = documentContentValidationSchema.safeParse(
    yXmlFragmentToDocumentContent(
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    ),
  );

  if (!result.success || hasRefusedLink(result.data)) {
    return null;
  }

  return result.data;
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

// One document's room in y-websocket's format (ADR-0010, decisions 2, 4 and
// 8). The room holds the document's Y.Doc and a trial copy kept equal to
// it. A change from an owner or an editor is applied to the copy first and
// the result checked; only a change that passes reaches the Y.Doc, the other
// connections and, as an ack with the server's state vector, its author. A
// change that fails is dropped, the copy is rebuilt from the Y.Doc and the
// author is closed with INVALID_CHANGE. A viewer's changes are dropped
// unread; a viewer still asks for what it lacks and has presence.
class YjsRoom implements ICollaborationRoom {
  private readonly awareness: awarenessProtocol.Awareness;

  private content: DocumentContent;

  private readonly doc = new Y.Doc();

  private readonly members = new Map<ICollaborationConnection, Member>();

  private readonly onChange: () => void;

  private trial: Y.Doc;

  public constructor({ content, onChange, state }: CreateRoomParameters) {
    this.onChange = onChange;

    if (state === null) {
      documentContentToYXmlFragment(
        withTrailingParagraph(content),
        this.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      );
    } else {
      Y.applyUpdate(this.doc, state);
    }

    const checked = readCheckedContent(this.doc);

    if (checked === null) {
      this.doc.destroy();

      throw new Error("The stored document fails the content check.");
    }

    this.content = sanitizeDocumentContent(checked);
    this.trial = copyDoc(this.doc);
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // The server has no presence of its own.
    this.awareness.setLocalState(null);
    this.awareness.on("update", this.handleAwarenessUpdate);
    this.doc.on("update", this.handleDocumentUpdate);
  }

  public destroy(): void {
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
      clientIds: new Set(),
      role: connection.role,
    });

    connection.send(
      encodeMessage((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
        syncProtocol.writeSyncStep1(encoder, this.doc);
      }),
    );

    const clientIds = [...this.awareness.getStates().keys()];

    if (clientIds.length > 0) {
      connection.send(this.encodeAwareness(clientIds));
    }
  }

  public leave(connection: ICollaborationConnection): void {
    const member = this.members.get(connection);

    this.members.delete(connection);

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

    if (member === undefined) {
      return;
    }

    try {
      const decoder = decoding.createDecoder(message);
      const type = decoding.readVarUint(decoder);

      switch (type) {
        case CollaborationYjsMessageType.SYNC: {
          this.readSync({ connection, decoder, role: member.role });
          break;
        }

        case CollaborationYjsMessageType.AWARENESS: {
          awarenessProtocol.applyAwarenessUpdate(
            this.awareness,
            decoding.readVarUint8Array(decoder),
            connection,
          );
          break;
        }

        case CollaborationYjsMessageType.QUERY_AWARENESS: {
          connection.send(
            this.encodeAwareness([...this.awareness.getStates().keys()]),
          );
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
      connection.close(CollaborationCloseCode.INVALID_CHANGE);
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

  private applyChecked(
    connection: ICollaborationConnection,
    update: Uint8Array,
  ): void {
    let checked: DocumentContentPayload | null = null;

    try {
      Y.applyUpdate(this.trial, update);
      checked = readCheckedContent(this.trial);
    } catch {
      checked = null;
    }

    if (checked === null) {
      this.trial.destroy();
      this.trial = copyDoc(this.doc);
      connection.close(CollaborationCloseCode.INVALID_CHANGE);

      return;
    }

    let isChanged = false;
    const markChanged = (): void => {
      isChanged = true;
    };

    this.doc.on("update", markChanged);
    // The connection is the origin: handleDocumentUpdate sends the change
    // to everyone but its author.
    Y.applyUpdate(this.doc, update, connection);
    this.doc.off("update", markChanged);

    connection.send(
      encodeMessage((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.ACK);
        encoding.writeVarUint8Array(encoder, Y.encodeStateVector(this.doc));
      }),
    );

    if (isChanged) {
      this.content = sanitizeDocumentContent(checked);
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

  private encodeAwareness(clientIds: number[]): Uint8Array {
    return encodeMessage((encoder) => {
      encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, clientIds),
      );
    });
  }

  // Presence goes to every connection, its author included: y-websocket
  // closes a connection that received nothing for 30 s, and a client
  // renews its presence every 15 s, so the echo keeps a lone client's
  // connection open (ADR-0010; checking clientID and `user` is ticket
  // collaboration/04).
  private readonly handleAwarenessUpdate = (
    { added, removed, updated }: AwarenessChanges,
    origin: unknown,
  ): void => {
    const member = this.findMember(origin);

    if (member !== undefined) {
      for (const clientId of added) {
        member.clientIds.add(clientId);
      }

      for (const clientId of removed) {
        member.clientIds.delete(clientId);
      }
    }

    this.broadcast(this.encodeAwareness([...added, ...updated, ...removed]));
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

  private findMember(origin: unknown): Member | undefined {
    const connection = this.findConnection(origin);

    return connection === null ? undefined : this.members.get(connection);
  }

  private readSync({
    connection,
    decoder,
    role,
  }: {
    connection: ICollaborationConnection;
    decoder: decoding.Decoder;
    role: DocumentAccessValue;
  }): void {
    const syncType = decoding.readVarUint(decoder);

    if (syncType === syncProtocol.messageYjsSyncStep1) {
      const stateVector = decoding.readVarUint8Array(decoder);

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
    if (role === DocumentAccess.VIEWER) {
      return;
    }

    this.applyChecked(connection, update);
  }
}

export { YjsRoom };
