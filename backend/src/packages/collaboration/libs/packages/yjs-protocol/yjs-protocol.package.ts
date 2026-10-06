import { CollaborationProtocol } from "@shared/index";
import {
  type CreateRoomParameters,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "../../interfaces/interfaces";
import { type YjsRoomLimits } from "./libs/types/types";
import { YjsRoom } from "./yjs-room.package";

// The protocol of main (ADR-0010, decision 1): rooms that speak
// y-websocket's messages over a Y.Doc, all with the same limits.
class YjsProtocol implements ICollaborationProtocol {
  public readonly name = CollaborationProtocol.YJS;

  private readonly limits: YjsRoomLimits;

  public constructor(limits: YjsRoomLimits) {
    this.limits = limits;
  }

  public createRoom(parameters: CreateRoomParameters): ICollaborationRoom {
    return new YjsRoom(parameters, this.limits);
  }
}

export { YjsProtocol };
