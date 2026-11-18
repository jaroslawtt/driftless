import {
  CollaborationCloseCode,
  type DocumentAccessValue,
} from "@shared/index";
import { type ServerWebSocket, type WebSocketHandler } from "bun";
import { type ICollaborationConnection } from "../../interfaces/interfaces";
import {
  type CollaborationConnectionData,
  type CollaborationRateLimits,
} from "../../types/types";
import { type CollaborationRoomRegistry } from "../room-registry/room-registry";
import { TokenBucket } from "~/libs/packages/token-bucket/token-bucket";

type Constructor = {
  rateLimits: CollaborationRateLimits;
  rooms: Pick<CollaborationRoomRegistry, "join" | "leave" | "message">;
};

// The largest message a connection may send, as the HTTP body limit of a
// document write (2 MiB): Bun closes a connection that sends more.
const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

// RFC 6455: an endpoint that receives data it cannot accept (here a text
// frame; the protocols speak binary only).
const UNSUPPORTED_DATA_CLOSE_CODE = 1003;

// Bun's socket behind the connection the registry and the rooms see.
class BunCollaborationConnection implements ICollaborationConnection {
  private readonly bytes: TokenBucket;

  private readonly messages: TokenBucket;

  private readonly socket: ServerWebSocket<CollaborationConnectionData>;

  public constructor(
    socket: ServerWebSocket<CollaborationConnectionData>,
    rateLimits: CollaborationRateLimits,
  ) {
    this.socket = socket;
    this.bytes = new TokenBucket(rateLimits.bytes);
    this.messages = new TokenBucket(rateLimits.messages);
  }

  public get accessReadAt(): number {
    return this.socket.data.accessReadAt;
  }

  public get generation(): string {
    return this.socket.data.generation;
  }

  public get role(): DocumentAccessValue {
    return this.socket.data.role;
  }

  public get sessionTokenHash(): string {
    return this.socket.data.sessionTokenHash;
  }

  public get userId(): string {
    return this.socket.data.userId;
  }

  public get userName(): string {
    return this.socket.data.userName;
  }

  public get avatarVersion(): null | number {
    return this.socket.data.avatarVersion;
  }

  public close(code: number, reason?: string): void {
    this.socket.close(code, reason);
  }

  // Spends one message and its bytes; false when either bucket is empty.
  public isWithinRate(byteLength: number): boolean {
    return this.messages.take(1) && this.bytes.take(byteLength);
  }

  public send(message: Uint8Array): void {
    this.socket.send(message);
  }
}

// The `websocket` object Bun.serve takes next to `fetch` (ADR-0010, decision
// 2, «Уточнение 2026-10-06»): connections that the upgrade route admitted go
// to the room registry. A connection admitted only to be told why it cannot
// stay (closeCode) is closed at once; one past its rate is closed with
// RATE_LIMITED; one whose outgoing buffer passes Bun's backpressure limit
// (16 MiB by default) is closed by Bun rather than buffered further.
const createCollaborationWebsocket = ({
  rateLimits,
  rooms,
}: Constructor): WebSocketHandler<CollaborationConnectionData> => {
  // Keyed by `ws.data`, the object the upgrade handed over, which Bun keeps
  // the same for one connection's open, message and close.
  const connections = new WeakMap<
    CollaborationConnectionData,
    BunCollaborationConnection
  >();

  return {
    closeOnBackpressureLimit: true,
    maxPayloadLength: MAX_PAYLOAD_BYTES,
    open: (socket) => {
      if (socket.data.closeCode !== null) {
        socket.close(socket.data.closeCode);

        return;
      }

      const connection = new BunCollaborationConnection(socket, rateLimits);

      connections.set(socket.data, connection);
      rooms.join(connection, {
        documentId: socket.data.documentId,
        protocol: socket.data.protocol,
      });
    },
    message: (socket, message) => {
      const connection = connections.get(socket.data);

      if (connection === undefined) {
        return;
      }

      if (typeof message === "string") {
        connection.close(UNSUPPORTED_DATA_CLOSE_CODE);

        return;
      }

      if (!connection.isWithinRate(message.length)) {
        connection.close(CollaborationCloseCode.RATE_LIMITED);

        return;
      }

      // A copy: a room may queue the message while it opens, and Bun does
      // not promise the buffer outlives the call.
      rooms.message(connection, new Uint8Array(message));
    },
    close: (socket) => {
      const connection = connections.get(socket.data);

      if (connection !== undefined) {
        connections.delete(socket.data);
        rooms.leave(connection);
      }
    },
  };
};

export { createCollaborationWebsocket };
