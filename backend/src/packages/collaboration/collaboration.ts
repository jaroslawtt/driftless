import { getDocumentSchemaVersion } from "@shared/index";
import { CollaborationTicketController } from "./collaboration-ticket.controller";
import { CollaborationController } from "./collaboration.controller";
import { CollaborationService } from "./collaboration.service";
import {
  COLLABORATION_HISTORY_TIMING,
  COLLABORATION_RATE_LIMITS,
  COLLABORATION_ROOM_LIMITS,
  COLLABORATION_ROOM_TIMING,
  COLLABORATION_TICKET_LIFETIME,
  COLLABORATION_TICKETS_PER_USER,
  YJS_ROOM_LIMITS,
} from "./libs/constants/constants";
import { CollaborationRoomRegistry } from "./libs/packages/room-registry/room-registry";
import { CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import { createCollaborationWebsocket } from "./libs/packages/websocket/websocket";
import { YjsProtocol } from "./libs/packages/yjs-protocol/yjs-protocol";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { token } from "~/libs/packages/token/token";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentCommentService } from "~/packages/document-comments/document-comments";
import { documentSharingService } from "~/packages/document-sharing/document-sharing";
import { documentVersionService } from "~/packages/document-versions/document-versions";
import {
  DocumentRepository,
  documentService,
  documentTrashPurger,
} from "~/packages/documents/documents";
import { SessionRepository } from "~/packages/sessions/session.repository";
import { sessionService } from "~/packages/sessions/sessions";
import { spaceAccessService } from "~/packages/spaces/spaces";
import { userAvatarRepository } from "~/packages/users/users";

// Real-time editing (ADR-0010): tickets, the websocket transport, the room
// registry and the Yjs protocol. Collaboration depends on documents and
// never the other way: the registry reaches DocumentService,
// DocumentSharingService and SessionService through the setters below.
const documentRepository = new DocumentRepository(database.client);
const sessionRepository = new SessionRepository(database.client);

const collaborationRooms = new CollaborationRoomRegistry({
  documentRepository,
  history: {
    capture: async (documentId, reason) =>
      await documentVersionService.captureAutomatic(documentId, { reason }),
    timing: COLLABORATION_HISTORY_TIMING,
  },
  limits: COLLABORATION_ROOM_LIMITS,
  protocols: [new YjsProtocol(YJS_ROOM_LIMITS)],
  sessionRepository,
  timing: COLLABORATION_ROOM_TIMING,
});

documentService.setLiveDocumentSource(collaborationRooms);
documentVersionService.setLiveDocumentSource(collaborationRooms);
documentVersionService.setRestoreCoordinator(collaborationRooms);
// A document moved to Trash closes its room (ADR-0011, decision 6).
documentService.setLifecycleListener(collaborationRooms);
// The hourly Trash purge tells the registry what it deleted.
documentTrashPurger.setLifecycleListener(collaborationRooms);
// Role changes, removed members and revoked sessions close the connections
// they end (ADR-0010, decision 10).
// A changed comment thread is announced to its document's room (ADR-0019,
// decision 3).
documentCommentService.setChangeListener(collaborationRooms);
documentSharingService.setAccessListener(collaborationRooms);
// The same listener for roles that come from a space (ADR-0020, decision 1).
spaceAccessService.setAccessListener(collaborationRooms);
sessionService.setRevocationListener(collaborationRooms);

const collaborationService = new CollaborationService({
  documentRepository,
  frontendOrigin: config.collaboration.frontendOrigin,
  schemaVersion: getDocumentSchemaVersion(),
  sessionRepository,
  strictProtocol: config.history.restoreEnabled,
  tickets: new CollaborationTicketStore({
    lifetime: COLLABORATION_TICKET_LIFETIME,
    maxPerUser: COLLABORATION_TICKETS_PER_USER,
    token,
  }),
  token,
  userAvatarRepository,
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
  isAccepting: () => collaborationRooms.isAccepting(),
});
// The `websocket` object of Bun.serve, exported by src/index.ts.
const collaborationWebsocket = createCollaborationWebsocket({
  rateLimits: COLLABORATION_RATE_LIMITS,
  rooms: collaborationRooms,
});

export {
  collaborationController,
  collaborationRooms,
  collaborationTicketController,
  collaborationWebsocket,
};
