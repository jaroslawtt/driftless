import { type DocumentContent } from "@shared/index";
import { type ICollaborationRoom } from "./collaboration-room.interface";

type CreateRoomParameters = {
  // The stored content: what the room starts from when `state` is null.
  content: DocumentContent;
  // Called after every change the room accepted, so the registry can plan
  // a write.
  onChange: () => void;
  // The stored collaboration state, null for a document never opened in a
  // room.
  state: null | Uint8Array;
};

// A synchronization protocol by the name in the endpoint's path (ADR-0010,
// decision 2): `yjs` in main. Everything else — transport, tickets, access,
// close codes, the registry, writes — is shared by all of them.
interface ICollaborationProtocol {
  createRoom(parameters: CreateRoomParameters): ICollaborationRoom;
  readonly name: string;
}

export { type CreateRoomParameters, type ICollaborationProtocol };
