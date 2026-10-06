import { CollaborationProtocol } from "@shared/index";
import {
  type CreateRoomParameters,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";
import { YjsRoom } from "./yjs-room.package";

// The protocol of main (ADR-0010, decision 1): rooms that speak
// y-websocket's messages over a Y.Doc.
class YjsProtocol implements ICollaborationProtocol {
  public readonly name = CollaborationProtocol.YJS;

  public createRoom(parameters: CreateRoomParameters): ICollaborationRoom {
    return new YjsRoom(parameters);
  }
}

export { YjsProtocol };
