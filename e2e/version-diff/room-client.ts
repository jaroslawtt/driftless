import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  CollaborationYjsMessageType,
  getDocumentSchemaVersion,
} from "@shared/index";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";

// A plain Node client of a document's room (ticket version-diff/05): the
// browser scenario needs edits on a 955 KB document that no one types by
// hand, so a second participant writes into the room over the real
// websocket, with a real ticket, as the page does.
const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";

class OriginWebSocket extends WebSocket {
  public constructor(url: string | URL) {
    // Node's WebSocket (undici) takes the headers as an options object.
    super(url, { headers: { Origin: FRONTEND } } as unknown as string[]);
  }
}

type RoomClient = {
  close: () => void;
  doc: Y.Doc;
  // Runs `edit` in one transaction and resolves once the room acknowledged it.
  edit: (edit: (fragment: Y.XmlFragment) => void) => Promise<void>;
};

const waitUntil = async (
  condition: () => boolean,
  what: string,
  timeoutMs = 60_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;

  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

const connectToRoom = async (
  documentId: string,
  token: string,
): Promise<RoomClient> => {
  const response = await fetch(
    `${BACKEND}/documents/${documentId}/collaboration-ticket`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        schemaVersion: getDocumentSchemaVersion(),
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`Ticket refused: ${String(response.status)}`);
  }

  const { ticket } = (await response.json()) as { ticket: string };
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(
    `${BACKEND.replace(/^http/, "ws")}/collaboration/yjs`,
    documentId,
    doc,
    {
      WebSocketPolyfill: OriginWebSocket as unknown as typeof WebSocket,
      disableBc: true,
      params: { ticket },
      shouldReconnect: () => false,
    },
  );
  let acks = 0;

  provider.messageHandlers[CollaborationYjsMessageType.ACK] = () => {
    acks += 1;
  };
  await waitUntil(() => provider.synced, "the room's first sync");

  return {
    doc,
    close: () => {
      provider.destroy();
      doc.destroy();
    },
    edit: async (edit) => {
      const before = acks;

      doc.transact(() => {
        edit(doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME));
      });
      await waitUntil(() => acks > before, "the room's acknowledgement");
    },
  };
};

export { connectToRoom, type RoomClient };
