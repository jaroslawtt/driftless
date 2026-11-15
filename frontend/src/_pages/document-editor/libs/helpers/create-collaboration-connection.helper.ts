import {
  type CollaborationCommentNotice,
  collaborationCommentNoticeValidationSchema,
  CollaborationCloseCode,
  CollaborationProtocol,
  CollaborationYjsMessageType,
  DocumentAccess,
  type DocumentAccessValue,
  getDocumentSchemaVersion,
} from "@shared/index";
import * as decoding from "lib0/decoding";
import { Awareness } from "y-protocols/awareness";
import { messageYjsSyncStep1 } from "y-protocols/sync";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import {
  type CollaborationConnectionState,
  type CollaborationFinalStatus,
} from "../types/types";
import { type CollaborationTicketAfterLeavingActionResult } from "~/packages/documents/documents";

// The pause before a new attempt: 100 ms, doubling with each failed one, at
// most 2.5 s, as y-websocket's own (ADR-0010, decision 12). Back to the
// start once a connection syncs.
const RETRY_DELAY_BASE = 100;
const RETRY_DELAY_MAX = 2500;
// How long the page waits for the first sync before it says Offline over
// the static text; attempts go on either way.
const FIRST_SYNC_TIMEOUT = 5000;
// At most ten presence updates a second leave the tab: a cursor moved on
// every keystroke would otherwise send one message per key.
const AWARENESS_INTERVAL = 100;
// How long a role change may take to redraw the page before the status
// offers Reload instead.
const ACCESS_CHANGE_TIMEOUT = 5000;
// How many role-change closes (4000) in a row whose next ticket brought the
// page's own role the connection takes before it stops: the server closes
// a viewer's change with 4000, and a tab whose Y.Doc holds one would send
// it again on every attempt.
const MAX_ROLE_CHANGES_WITHOUT_NEW_ROLE = 2;
// What a websocket close that is not one of ours means: try again.
const RECONNECT = "reconnect";

type Options = {
  // A comment thread changed (ADR-0019, decision 3): the server's COMMENTS
  // message, checked. Absent for a connection that shows no comments
  // (sendAfterLeaving's).
  onCommentNotice?: (notice: CollaborationCommentNotice) => void;
  // The connection synced (the first time and after each reconnect): what
  // a notice missed meanwhile is read again.
  onCommentsResync?: () => void;
  documentId: string;
  // The tab's Y.Doc, empty until the first sync fills it.
  document: Y.Doc;
  // Lives as long as `document` (createPendingChanges).
  pendingChanges: CollaborationPendingChanges;
  // The page's presence (DocumentSaveProvider), which lives as long as
  // `document` and which this connection sends and fills with the others';
  // null for a connection that shows nobody: sendAfterLeaving's, whose page
  // is gone (it gets an awareness of its own with no local state).
  awareness: Awareness | null;
  // Every client id seen in the server's state vectors (sync step 1, acks).
  // Lives as long as `document`, like `pendingChanges`: a new connection on
  // the same Y.Doc (an effect run again, sendAfterLeaving) must refuse a
  // rebuilt room as the old one would.
  knownClientIds: Set<number>;
  // The generation of the document the page's Y.Doc belongs to (ADR-0017,
  // decision 6): null until the first ticket names it, then the same for
  // every connection on this Y.Doc, like `knownClientIds`. Every later
  // ticket asks for it (`expectedGeneration`), and a ticket that names
  // another one stops the page with generation-changed.
  generation: CollaborationGeneration;
  // Called once with the generation, when the first ticket of the page
  // names it and before the socket opens: what must not reach the room
  // before the page knows its generation (a local copy) is applied here.
  onGeneration?: (generation: string) => void;
  // The role the page was drawn for. A ticket that names another one means
  // the owner changed it: the page is drawn again (onAccessChange).
  access: DocumentAccessValue;
  // The user the page was drawn for. A ticket issued to another user means
  // the browser's session changed hands (signed out, someone else signed
  // in): the connection stops with session-changed and sends nothing as
  // that user, and the page writes no more to the first user's local copy
  // (ADR-0014, «Уточнение 2026-10-27»).
  userId: string;
  // collaborationTicketAction for the page; for the connection that sends
  // a left page's changes, collaborationTicketAfterLeavingAction, which
  // answers unauthorized where the other redirects.
  getTicket: (
    documentId: string,
    schemaVersion: string,
    expectedGeneration?: string,
  ) => Promise<CollaborationTicketAfterLeavingActionResult>;
  onStateChange: (state: CollaborationConnectionState) => void;
  onAccessChange: () => void;
  // Tests hand in a fake; the browser's own otherwise.
  WebSocketPolyfill?: typeof WebSocket;
};

// The page's generation, kept next to its Y.Doc (see `generation` above).
type CollaborationGeneration = { current: null | string };

type CollaborationConnection = {
  // The presence this connection sends: the page's, or its own empty one.
  awareness: Awareness;
  // The y-websocket provider itself: tests reach its watchdog through it.
  provider: WebsocketProvider;
  // Starts the first attempt.
  connect: () => void;
  // Stops syncing for good with this status: the editor's content check
  // failed (contentError).
  fail: (status: CollaborationFinalStatus) => void;
  destroy: () => void;
};

type CloseOutcome = CollaborationFinalStatus | typeof RECONNECT;

// ADR-0010, decision 9. 4000 (the role changed) and 1012 (the server
// restarts) reconnect with a new ticket, and so does 4401 (the session
// ended): the next ticket request answers 401, which the action turns into
// a redirect to /session-expired. Any other code of the 4400–4499 range is
// a refusal too, with a message of its own; the rest reconnect.
const getCloseOutcome = (code: number): CloseOutcome => {
  switch (code) {
    case CollaborationCloseCode.CANNOT_OPEN: {
      return "cannot-open";
    }
    case CollaborationCloseCode.ACCESS_REVOKED: {
      return "access-revoked";
    }
    case CollaborationCloseCode.DOCUMENT_DELETED: {
      return "deleted";
    }
    case CollaborationCloseCode.DOCUMENT_TRASHED: {
      return "trashed";
    }
    case CollaborationCloseCode.PROTOCOL_CONFLICT: {
      return "protocol-conflict";
    }
    case CollaborationCloseCode.DOCUMENT_TOO_LARGE: {
      return "too-large";
    }
    case CollaborationCloseCode.INVALID_CHANGE: {
      return "invalid-change";
    }
    case CollaborationCloseCode.SCHEMA_MISMATCH: {
      return "schema-mismatch";
    }
    case CollaborationCloseCode.RATE_LIMITED: {
      return "rate-limited";
    }
    case CollaborationCloseCode.GENERATION_CHANGED: {
      return "generation-changed";
    }
    case CollaborationCloseCode.CLIENT_UPDATE_REQUIRED: {
      return "update-required";
    }
    case CollaborationCloseCode.SESSION_ENDED: {
      return RECONNECT;
    }
    default: {
      return code >= CollaborationCloseCode.CANNOT_OPEN &&
        code < CollaborationCloseCode.CANNOT_OPEN + 100
        ? "closed"
        : RECONNECT;
    }
  }
};

// This tab's own changes and how far the server has acknowledged them, as
// counts of Y.Doc updates: `made` grows with every change of this tab,
// `confirmed` is the `made` an ack has covered. Counted by updates, not by
// state vectors: a deletion goes into the delete set and leaves the state
// vector as it was. Kept by the page next to its Y.Doc, so a new connection
// on the same Y.Doc (an effect run again) still knows what is unconfirmed.
type CollaborationPendingChanges = {
  made: number;
  confirmed: number;
};

const createPendingChanges = (): CollaborationPendingChanges => {
  return { made: 0, confirmed: 0 };
};

// The document's connection to its room (ADR-0010, decisions 3, 8, 9, 12):
// y-websocket's WebsocketProvider, with the attempts run here rather than
// by the library.
//
// - Every attempt takes a new single-use ticket from the server action and
//   puts it in `provider.params`; the provider never reconnects by itself
//   (shouldReconnect is false and every close turns shouldConnect off, so
//   the setupWS y-websocket schedules does nothing). A refusal before the
//   upgrade reaches the browser only as a close 1006; the next ticket
//   request tells why: a 401 redirects (in the action), a 404 is final.
// - The server's ack (a message type y-protocols lacks) carries its state
//   vector: the tab's changes are all on the server when its own state
//   vector is not ahead of the last one received (status saved, else
//   saving).
// - A reconnection checks the room before the provider answers it: every
//   client id the tab has seen in the server's state must still be there.
//   A room rebuilt from the stored JSON lacks them, and this tab's Y.Doc,
//   whose structs that room does not have, would come back as a second
//   copy of the text. The tab stops instead (reloaded-elsewhere). A server
//   that lost a room's unsaved changes in a crash looks the same and stops
//   the tab too: the price of never doubling the text.
// - Close codes of the refusals are final: a status with Reload, no new
//   attempt. BroadcastChannel is off, so tabs exchange changes only through
//   the server, which checks them.
const createCollaborationConnection = ({
  documentId,
  document,
  pendingChanges,
  awareness: pageAwareness,
  knownClientIds,
  generation,
  onGeneration,
  access,
  userId,
  getTicket,
  onStateChange,
  onAccessChange,
  onCommentNotice,
  onCommentsResync,
  WebSocketPolyfill,
}: Options): CollaborationConnection => {
  const awareness = pageAwareness ?? new Awareness(document);

  if (pageAwareness === null) {
    awareness.setLocalState(null);
  }

  const provider = new WebsocketProvider("", documentId, document, {
    connect: false,
    disableBc: true,
    awareness,
    shouldReconnect: (): boolean => false,
    ...(WebSocketPolyfill === undefined ? {} : { WebSocketPolyfill }),
  });
  const schemaVersion = getDocumentSchemaVersion();
  // For every message of this connection that carried changes (an update,
  // the sync step 2 that answers the server's step 1), the `made` it
  // covered, oldest first. The server acks each accepted one; an ack
  // confirms the oldest. Updates sent before that step 2 are acked after it
  // (the room queues them), so an ack may confirm less than it could, never
  // more, and the last ack confirms everything sent. Emptied on a close: the
  // next connection's step 2 carries every change the server may lack,
  // deletions included (encodeStateAsUpdate writes the whole delete set).
  const sentChanges: number[] = [];
  let finalStatus: CollaborationFinalStatus | null = null;
  let isStarted = false;
  let isStopped = false;
  let isDestroyed = false;
  let isSynced = false;
  let isFirstSyncLate = false;
  let hasChanged = false;
  let failedAttempts = 0;
  // A 4000 close whose next ticket has not come yet, and how many 4000
  // closes in a row brought the page's own role back: "in a row" means
  // with no ack between them. An ack says the room takes this tab's
  // changes; a sync would not, since it comes before the room closes a
  // viewer's change.
  let isRoleChangeClose = false;
  let roleChangesWithoutNewRole = 0;
  let retryTimer: null | ReturnType<typeof setTimeout> = null;
  let firstSyncTimer: null | ReturnType<typeof setTimeout> = null;
  let accessChangeTimer: null | ReturnType<typeof setTimeout> = null;
  let lastState: CollaborationConnectionState | null = null;

  // A viewer's changes are never acknowledged (the server drops them), and
  // a viewer makes none of its own: only y-tiptap may touch its Y.Doc (an
  // element ProseMirror cannot build). It never waits for the server.
  // Before the first sync too: the new document's Y.Doc may hold changes
  // made while POST /documents was out, which only this connection's sync
  // will send.
  const hasUnconfirmedChanges = (): boolean => {
    return (
      access !== DocumentAccess.VIEWER &&
      pendingChanges.made > pendingChanges.confirmed
    );
  };

  const getState = (): CollaborationConnectionState => {
    const hasUnconfirmed = hasUnconfirmedChanges();
    const status =
      finalStatus ??
      (provider.synced
        ? hasUnconfirmed
          ? "saving"
          : "saved"
        : isSynced || isFirstSyncLate
          ? "offline"
          : "connecting");

    return {
      status,
      isSynced,
      hasUnconfirmedChanges: hasUnconfirmed,
      hasChanged,
    };
  };

  const emit = (): void => {
    const state = getState();

    if (
      lastState === null ||
      lastState.status !== state.status ||
      lastState.isSynced !== state.isSynced ||
      lastState.hasUnconfirmedChanges !== state.hasUnconfirmedChanges ||
      lastState.hasChanged !== state.hasChanged
    ) {
      lastState = state;
      onStateChange(state);
    }
  };

  const clearTimers = (): void => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    if (firstSyncTimer !== null) {
      clearTimeout(firstSyncTimer);
      firstSyncTimer = null;
    }
  };

  const stop = (): void => {
    isStopped = true;
    clearTimers();
    provider.disconnect();
  };

  const finish = (status: CollaborationFinalStatus): void => {
    if (finalStatus !== null) {
      return;
    }

    finalStatus = status;
    stop();
    emit();
  };

  const rememberServerState = (state: Map<number, number>): void => {
    for (const client of state.keys()) {
      knownClientIds.add(client);
    }
  };

  // The room sets the clock of every presence state it sends (ticket
  // collaboration/04), and a room opened again — after a restart (1012), or
  // 30 s after everyone left — starts those clocks over. y-protocols keeps
  // the last clock of every client it has seen, its state removed or not,
  // and drops a state whose clock is not newer: the others' presence would
  // stay hidden until the new room's clocks passed the old ones. Before
  // each attempt the clocks of clients without a state (y-websocket removed
  // them when the last connection closed) are forgotten; the tab's own is
  // kept.
  const forgetRemotePresenceClocks = (): void => {
    for (const client of [...awareness.meta.keys()]) {
      if (client !== awareness.clientID && !awareness.states.has(client)) {
        awareness.meta.delete(client);
      }
    }
  };

  const attempt = async (): Promise<void> => {
    retryTimer = null;

    let result: CollaborationTicketAfterLeavingActionResult;

    try {
      result =
        generation.current === null
          ? await getTicket(documentId, schemaVersion)
          : await getTicket(documentId, schemaVersion, generation.current);
    } catch {
      // The action could not be reached (the Next server is down): as any
      // other failure, try again.
      result = { status: "error", message: "" };
    }

    if (isStopped) {
      return;
    }

    switch (result.status) {
      case "success": {
        if (result.data.userId !== userId) {
          finish("session-changed");

          return;
        }

        if (result.data.access !== access) {
          stop();
          onAccessChange();

          // onAccessChange may destroy this connection (sendAfterLeaving
          // closes on it); a timer set after that would outlive it.
          if (isDestroyed) {
            return;
          }

          // The page is drawn again with the new role and this connection
          // destroyed with it; if that does not happen (the refresh failed,
          // or brought the old role back), the page says so and offers
          // Reload rather than sit there without a connection.
          accessChangeTimer = setTimeout(() => {
            accessChangeTimer = null;
            finish("access-changed");
          }, ACCESS_CHANGE_TIMEOUT);

          return;
        }

        // The room closed this tab for a role change, and the ticket says
        // the role is the page's own: changed and changed back, or the room
        // refused a change of this tab as a viewer's (its Y.Doc holds one
        // the room lacks, sent again on every attempt). The second time in
        // a row the page offers Reload instead of trying forever.
        if (isRoleChangeClose) {
          isRoleChangeClose = false;
          roleChangesWithoutNewRole += 1;

          if (roleChangesWithoutNewRole >= MAX_ROLE_CHANGES_WITHOUT_NEW_ROLE) {
            finish("access-changed");

            return;
          }
        }

        // The server checks `expectedGeneration` too; this is the same
        // check on this side, so a ticket of another generation never opens
        // a socket the page's Y.Doc could be sent through.
        if (
          generation.current !== null &&
          generation.current !== result.data.generation
        ) {
          finish("generation-changed");

          return;
        }

        if (generation.current === null) {
          generation.current = result.data.generation;
          onGeneration?.(result.data.generation);
        }

        forgetRemotePresenceClocks();
        provider.serverUrl = `${result.data.url}/${CollaborationProtocol.YJS}`;
        provider.params = { ticket: result.data.ticket };
        provider.connect();

        return;
      }
      // unauthorized comes only from the ticket that never redirects
      // (sendAfterLeaving's): the session is gone, nothing more can be sent.
      case "not-found":
      case "unauthorized": {
        finish("unavailable");

        return;
      }
      case "generation-changed": {
        finish("generation-changed");

        return;
      }
      case "update-required": {
        finish("update-required");

        return;
      }
      case "error": {
        scheduleAttempt();

        return;
      }
      default: {
        const exhaustive: never = result;

        return exhaustive;
      }
    }
  };

  const scheduleAttempt = (): void => {
    const delay = Math.min(
      RETRY_DELAY_BASE * 2 ** failedAttempts,
      RETRY_DELAY_MAX,
    );

    failedAttempts += 1;
    retryTimer = setTimeout(() => {
      void attempt();
    }, delay);
    emit();
  };

  // Answers the server's sync step 1 only when the room is the one this tab
  // synced with before (see above); the provider's own handler does the
  // rest.
  const readSync = provider.messageHandlers[CollaborationYjsMessageType.SYNC];

  provider.messageHandlers[CollaborationYjsMessageType.SYNC] = (
    encoder,
    decoder,
    current,
    emitSynced,
    messageType,
  ): void => {
    const peek = decoding.clone(decoder);

    if (decoding.readVarUint(peek) === messageYjsSyncStep1) {
      const state = Y.decodeStateVector(decoding.readVarUint8Array(peek));

      if ([...knownClientIds].some((client) => !state.has(client))) {
        finish("reloaded-elsewhere");

        return;
      }

      rememberServerState(state);
      readSync?.(encoder, decoder, current, emitSynced, messageType);
      // The provider sends the step 2 written into `encoder`.
      sentChanges.push(pendingChanges.made);

      return;
    }

    readSync?.(encoder, decoder, current, emitSynced, messageType);
  };
  provider.messageHandlers[CollaborationYjsMessageType.ACK] = (
    _encoder,
    decoder,
  ): void => {
    rememberServerState(
      Y.decodeStateVector(decoding.readVarUint8Array(decoder)),
    );

    const covered = sentChanges.shift();

    roleChangesWithoutNewRole = 0;

    if (covered !== undefined) {
      pendingChanges.confirmed = Math.max(pendingChanges.confirmed, covered);
    }

    emit();
  };

  let hasWarnedOfCommentNotice = false;

  // A short notice and nothing else: which thread, its version, whether it
  // is gone. A message that cannot be read is skipped, once logged per
  // connection; it never closes the connection.
  provider.messageHandlers[CollaborationYjsMessageType.COMMENTS] = (
    _encoder,
    decoder,
  ): void => {
    let notice: CollaborationCommentNotice | null = null;

    try {
      const threadId = decoding.readVarString(decoder);
      const version = decoding.readVarUint(decoder);
      const flags = decoding.readVarUint(decoder);
      const parsed = collaborationCommentNoticeValidationSchema.safeParse({
        threadId,
        version,
        deleted: (flags & 1) === 1,
      });

      notice = parsed.success ? parsed.data : null;
    } catch {
      notice = null;
    }

    if (notice === null) {
      if (!hasWarnedOfCommentNotice) {
        hasWarnedOfCommentNotice = true;
        console.warn("A comment notice could not be read and was skipped.");
      }

      return;
    }

    if (!isStopped) {
      onCommentNotice?.(notice);
    }
  };

  provider.on("connection-close", (event) => {
    // y-websocket schedules its own attempt after every close; with
    // shouldConnect off it does nothing.
    provider.shouldConnect = false;
    sentChanges.length = 0;

    if (isStopped) {
      return;
    }

    // null: closed on this side, by the provider's watchdog (no message
    // for 30 s).
    const outcome = event === null ? RECONNECT : getCloseOutcome(event.code);

    isRoleChangeClose =
      event !== null && event.code === CollaborationCloseCode.ROLE_CHANGED;

    if (outcome === RECONNECT) {
      scheduleAttempt();
    } else {
      finish(outcome);
    }
  });
  provider.on("sync", (synced) => {
    if (synced) {
      isSynced = true;
      failedAttempts = 0;
      onCommentsResync?.();

      if (firstSyncTimer !== null) {
        clearTimeout(firstSyncTimer);
        firstSyncTimer = null;
      }
    }

    emit();
  });
  provider.on("status", emit);

  const onDocumentUpdate = (_update: Uint8Array, origin: unknown): void => {
    // Everything the provider applies came from the server.
    if (origin !== provider) {
      pendingChanges.made += 1;

      // The provider sends it now if the socket is open (its own update
      // listener, registered first, has just done so); otherwise the next
      // connection's step 2 carries it.
      if (
        provider.wsconnected &&
        provider.ws !== null &&
        provider.ws.readyState === provider.ws.OPEN
      ) {
        sentChanges.push(pendingChanges.made);
      }
    }

    // The first sync fills the Y.Doc before the provider calls it synced.
    if (isSynced) {
      hasChanged = true;
    }

    emit();
  };

  document.on("update", onDocumentUpdate);

  // Presence goes out at most once per AWARENESS_INTERVAL: the provider's
  // own listener is replaced by one that gathers the changes and hands them
  // to it together. Only this tab's own state goes: the provider's listener
  // would also send back every state it received from the room (the room
  // drops them, but they would spend this connection's presence budget and
  // could push its own cursor out of the room's queue).
  const pendingAwareness = new Set<number>();
  let awarenessTimer: null | ReturnType<typeof setTimeout> = null;
  let awarenessSentAt = Number.NEGATIVE_INFINITY;

  const sendAwareness = (): void => {
    awarenessTimer = null;

    if (pendingAwareness.size === 0) {
      return;
    }

    const changed = [...pendingAwareness];

    pendingAwareness.clear();
    awarenessSentAt = Date.now();
    provider._awarenessUpdateHandler(
      { added: [], updated: changed, removed: [] },
      null,
    );
  };

  const onAwarenessUpdate = ({
    added,
    updated,
    removed,
  }: {
    added: number[];
    updated: number[];
    removed: number[];
  }): void => {
    for (const client of [...added, ...updated, ...removed]) {
      if (client === awareness.clientID) {
        pendingAwareness.add(client);
      }
    }

    if (pendingAwareness.size === 0 || awarenessTimer !== null) {
      return;
    }

    const wait = awarenessSentAt + AWARENESS_INTERVAL - Date.now();

    if (wait <= 0) {
      sendAwareness();
    } else {
      awarenessTimer = setTimeout(sendAwareness, wait);
    }
  };

  awareness.off("update", provider._awarenessUpdateHandler);

  // Without the page's presence the connection shows nobody and sends no
  // presence at all; it reads none either. The room may still hold the
  // state of the page's last connection (whose leave has not run) and send
  // it on join: under the tab's client id that state would become this
  // awareness's local one and go back out (on the next open), pinning the
  // departed page's cursor in the room.
  if (pageAwareness === null) {
    provider.messageHandlers[CollaborationYjsMessageType.AWARENESS] =
      (): void => {};
  } else {
    awareness.on("update", onAwarenessUpdate);
  }

  return {
    awareness,
    provider,
    connect: (): void => {
      if (isStarted || isStopped) {
        return;
      }

      isStarted = true;
      firstSyncTimer = setTimeout(() => {
        firstSyncTimer = null;
        isFirstSyncLate = true;
        emit();
      }, FIRST_SYNC_TIMEOUT);
      emit();
      void attempt();
    },
    fail: finish,
    destroy: (): void => {
      isDestroyed = true;
      stop();

      if (accessChangeTimer !== null) {
        clearTimeout(accessChangeTimer);
      }

      if (awarenessTimer !== null) {
        clearTimeout(awarenessTimer);
      }

      awareness.off("update", onAwarenessUpdate);
      document.off("update", onDocumentUpdate);
      provider.destroy();

      // The page's presence outlives its connections.
      if (pageAwareness === null) {
        awareness.destroy();
      }
    },
  };
};

export {
  type CollaborationConnection,
  type CollaborationGeneration,
  createCollaborationConnection,
  createPendingChanges,
  type CollaborationPendingChanges,
};
