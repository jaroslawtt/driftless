import { CollaborationYjsMessageType } from "@shared/index";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";

// A collaboration room in memory for tests (y-protocols, as the backend's):
// sync step 1 on joining, the answer to the client's step 1, and an ack
// with the room's state vector after every accepted update. Messages reach
// the client one macrotask after they are sent, in order, so a test needs no
// fake timers. `createSocket` makes the class a connection takes as its
// `WebSocketPolyfill`.

const encode = (write: (encoder: encoding.Encoder) => void): Uint8Array => {
  const encoder = encoding.createEncoder();

  write(encoder);

  return encoding.toUint8Array(encoder);
};

type FakeSocketInstance = {
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null;
  onopen: (() => void) | null;
  readyState: number;
};

class FakeCollaborationRoom {
  public readonly doc: Y.Doc;

  // Whether accepted updates are acknowledged.
  public isAcking = true;

  // The URLs the client opened.
  public readonly urls: string[] = [];

  // The updates the room accepted.
  public readonly received: Uint8Array[] = [];

  public readonly sockets = new Set<FakeSocketInstance>();

  public constructor(doc: Y.Doc) {
    this.doc = doc;
  }

  // The class a connection opens sockets with.
  public createSocket(): typeof WebSocket {
    return createFakeSocketClass(this);
  }

  // The room closes every connection with this code.
  public closeAll(code: number): void {
    for (const socket of [...this.sockets]) {
      socket.readyState = 3;
      this.sockets.delete(socket);
      setTimeout(() => {
        socket.onclose?.({ code, reason: "" });
      }, 0);
    }
  }

  public send(socket: FakeSocketInstance, messages: Uint8Array[]): void {
    for (const message of messages) {
      setTimeout(() => {
        if (socket.readyState === 1) {
          socket.onmessage?.({ data: message.slice().buffer });
        }
      }, 0);
    }
  }

  public receive(socket: FakeSocketInstance, message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);

    if (decoding.readVarUint(decoder) !== CollaborationYjsMessageType.SYNC) {
      return;
    }

    const syncType = decoding.readVarUint(decoder);
    const payload = decoding.readVarUint8Array(decoder);

    if (syncType === syncProtocol.messageYjsSyncStep1) {
      this.send(socket, [
        encode((encoder) => {
          encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
          syncProtocol.writeSyncStep2(encoder, this.doc, payload);
        }),
      ]);

      return;
    }

    this.received.push(payload);
    Y.applyUpdate(this.doc, payload);

    if (this.isAcking) {
      this.send(socket, [
        encode((encoder) => {
          encoding.writeVarUint(encoder, CollaborationYjsMessageType.ACK);
          encoding.writeVarUint8Array(encoder, Y.encodeStateVector(this.doc));
        }),
      ]);
    }
  }
}

function createFakeSocketClass(room: FakeCollaborationRoom): typeof WebSocket {
  class FakeSocket implements FakeSocketInstance {
    public static readonly OPEN = 1;

    public readonly OPEN = 1;

    public binaryType = "blob";

    public readyState = 0;

    public onclose: ((event: { code: number; reason: string }) => void) | null =
      null;

    public onerror: ((event: unknown) => void) | null = null;

    public onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;

    public onopen: (() => void) | null = null;

    public constructor(url: string) {
      room.urls.push(url);
      room.sockets.add(this);
      setTimeout(() => {
        this.readyState = 1;
        room.send(this, [
          encode((encoder) => {
            encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
            syncProtocol.writeSyncStep1(encoder, room.doc);
          }),
        ]);
        this.onopen?.();
      }, 0);
    }

    public close(): void {
      this.readyState = 3;
      room.sockets.delete(this);
    }

    public send(data: ArrayBuffer | Uint8Array): void {
      room.receive(this, new Uint8Array(data));
    }
  }

  return FakeSocket as unknown as typeof WebSocket;
}

export { FakeCollaborationRoom };
