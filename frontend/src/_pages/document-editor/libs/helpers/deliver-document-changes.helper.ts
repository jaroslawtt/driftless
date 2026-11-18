import { DocumentAccess } from "@shared/index";
import { type CollaborationFinalStatus } from "../types/types";
import {
  createCollaborationConnection,
  type CollaborationConnection,
} from "./create-collaboration-connection.helper";
import { isCollaborationFinal } from "./is-collaboration-final.helper";

// How long a connection that delivers changes keeps trying before it gives
// up (30 s).
const DELIVERY_TIMEOUT = 30_000;

type DeliveryOutcome =
  // The room acknowledged every change of this Y.Doc.
  | { status: "saved" }
  // The connection ended first: a final status of the room, a role change, or
  // the timeout.
  | { reason: "timeout" | CollaborationFinalStatus; status: "failed" };

type DeliverDocumentChangesOptions = Pick<
  Parameters<typeof createCollaborationConnection>[0],
  | "access"
  | "document"
  | "documentId"
  | "generation"
  | "getTicket"
  | "knownClientIds"
  | "pendingChanges"
  | "userId"
> & {
  // Called once, at the first sync, before the acknowledgement is waited
  // for: a caller that has changes to make in the synced Y.Doc makes them
  // here (the import's replacement of its placeholders).
  onSynced?: () => void;
  // The room has acknowledged them (called before the connection closes).
  onSaved?: () => void;
  // Called once, as the connection closes, with how it ended.
  onEnd?: (outcome: DeliveryOutcome) => void;
  // For tests.
  timeout?: number;
  WebSocketPolyfill?: typeof WebSocket;
};

// One connection with no page behind it that delivers a Y.Doc's changes the
// room has not acknowledged: it closes once the room has acknowledged them,
// on a refusal for good, on a role change, or after the timeout. Used by
// the editor page that was left (sendAfterLeaving) and by the import, which
// edits the document it created outside any editor. It shows nobody
// (`awareness: null`) and shares the Y.Doc's knownClientIds, so a room
// rebuilt from the stored JSON gets no sync step 2 from it.
const deliverDocumentChanges = ({
  access,
  document,
  documentId,
  generation,
  getTicket,
  knownClientIds,
  onEnd,
  onSaved,
  onSynced,
  pendingChanges,
  timeout = DELIVERY_TIMEOUT,
  userId,
  WebSocketPolyfill,
}: DeliverDocumentChangesOptions): void => {
  let timer: null | ReturnType<typeof setTimeout> = null;
  let isClosed = false;
  let isSyncHandled = false;
  let connection: CollaborationConnection | null = null;

  const close = (outcome: DeliveryOutcome): void => {
    if (isClosed) {
      return;
    }

    isClosed = true;

    if (timer !== null) {
      clearTimeout(timer);
    }

    connection?.destroy();
    onEnd?.(outcome);
  };

  // As the connection counts them: a viewer never waits.
  const hasUnconfirmed = (): boolean => {
    return (
      access !== DocumentAccess.VIEWER &&
      pendingChanges.made > pendingChanges.confirmed
    );
  };

  connection = createCollaborationConnection({
    documentId,
    document,
    pendingChanges,
    awareness: null,
    knownClientIds,
    generation,
    access,
    userId,
    getTicket,
    ...(WebSocketPolyfill === undefined ? {} : { WebSocketPolyfill }),
    onStateChange: (state) => {
      if (isClosed) {
        return;
      }

      let isUnconfirmed = state.hasUnconfirmedChanges;

      if (state.isSynced && !isSyncHandled) {
        const madeBefore = pendingChanges.made;

        isSyncHandled = true;
        onSynced?.();

        // The state was read before onSynced made its changes.
        if (pendingChanges.made > madeBefore) {
          isUnconfirmed = hasUnconfirmed();
        }
      }

      if (state.isSynced && !isUnconfirmed) {
        onSaved?.();
        close({ status: "saved" });

        return;
      }

      if (isCollaborationFinal(state.status)) {
        close({
          status: "failed",
          reason: state.status,
        });
      }
    },
    onAccessChange: () => {
      close({ status: "failed", reason: "access-changed" });
    },
  });

  timer = setTimeout(() => {
    close({ status: "failed", reason: "timeout" });
  }, timeout);
  connection.connect();
};

export {
  DELIVERY_TIMEOUT,
  deliverDocumentChanges,
  type DeliverDocumentChangesOptions,
  type DeliveryOutcome,
};
