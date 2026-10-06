import { getDocumentSchemaVersion } from "@shared/index";
import { CollaborationTicketController } from "./collaboration-ticket.controller";
import { CollaborationController } from "./collaboration.controller";
import { CollaborationService } from "./collaboration.service";
import {
  COLLABORATION_ROOM_TIMING,
  COLLABORATION_TICKET_LIFETIME,
} from "./libs/constants/constants";
import { CollaborationRoomRegistry } from "./libs/packages/room-registry/room-registry";
import { CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import { createCollaborationWebsocket } from "./libs/packages/websocket/websocket";
import { YjsProtocol } from "./libs/packages/yjs-protocol/yjs-protocol";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { sessionPlugin } from "~/packages/auth/auth";
import {
  DocumentRepository,
  documentService,
} from "~/packages/documents/documents";
import { SessionRepository } from "~/packages/sessions/session.repository";

// Real-time editing (ADR-0010): tickets, the websocket transport, the room
// registry and the Yjs protocol. Collaboration depends on documents and
// never the other way: the registry reaches DocumentService through the
// setter below.
const documentRepository = new DocumentRepository(database.client);

const collaborationRooms = new CollaborationRoomRegistry({
  documentRepository,
  protocols: [new YjsProtocol()],
  timing: COLLABORATION_ROOM_TIMING,
});

documentService.setLiveDocumentSource(collaborationRooms);

const collaborationService = new CollaborationService({
  documentRepository,
  frontendOrigin: config.collaboration.frontendOrigin,
  schemaVersion: getDocumentSchemaVersion(),
  sessionRepository: new SessionRepository(database.client),
  tickets: new CollaborationTicketStore({
    lifetime: COLLABORATION_TICKET_LIFETIME,
    token,
  }),
  token,
});
// Mounted under ApiPath.DOCUMENTS, next to the documents controller.
const collaborationTicketController = new CollaborationTicketController({
  collaborationService,
  sessionPlugin,
});
// Mounted under ApiPath.COLLABORATION.
const collaborationController = new CollaborationController({
  collaborationService,
  hasProtocol: (name) => collaborationRooms.hasProtocol(name),
});
// The `websocket` object of Bun.serve, exported by src/index.ts.
const collaborationWebsocket = createCollaborationWebsocket({
  rooms: collaborationRooms,
});

export {
  collaborationController,
  collaborationRooms,
  collaborationTicketController,
  collaborationWebsocket,
};
