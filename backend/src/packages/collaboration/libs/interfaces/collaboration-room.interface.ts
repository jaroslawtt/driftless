import {
  type CollaborationCommentNotice,
  type DocumentAccessValue,
  type DocumentContent,
} from "@shared/index";
import { type ICollaborationConnection } from "./collaboration-connection.interface";

// One document's room in one protocol (ADR-0010, decision 2). Only the
// protocol knows the message format; the registry hands every connection's
// bytes over and asks for what it stores.
interface ICollaborationRoom {
  // Tells every open connection, viewers too, that a comment thread changed
  // (ADR-0019, decision 3). No text; nothing is queued for a closed one.
  announceComment(notice: CollaborationCommentNotice): void;
  destroy(): void;
  // The document as the room holds it: valid and sanitized, ready for the
  // `content` column, `title` and `excerpt`.
  getContent(): DocumentContent;
  // The protocol's own state for `collaboration_state`, or null when it
  // keeps none.
  getState(): null | Uint8Array;
  join(connection: ICollaborationConnection): void;
  leave(connection: ICollaborationConnection): void;
  message(connection: ICollaborationConnection, message: Uint8Array): void;
  setRole(
    connection: ICollaborationConnection,
    role: DocumentAccessValue,
  ): void;
}

export { type ICollaborationRoom };
