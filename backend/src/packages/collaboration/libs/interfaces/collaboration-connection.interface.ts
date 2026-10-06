import { type DocumentAccessValue } from "@shared/index";

// One websocket connection as the room registry and the protocols see it
// (ADR-0010, decision 2): who is connected, with which role, and how to
// send bytes or close. They never touch Bun's socket.
interface ICollaborationConnection {
  close(code: number, reason?: string): void;
  readonly role: DocumentAccessValue;
  send(message: Uint8Array): void;
  readonly userId: string;
}

export { type ICollaborationConnection };
