import {
  CollaborationCloseCode,
  getDocumentSchemaVersion,
} from "@shared/index";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { FakeCollaborationRoom } from "../test-helpers/fake-collaboration-room.helper";
import {
  createPendingChanges,
  type CollaborationGeneration,
} from "./create-collaboration-connection.helper";
import {
  deliverDocumentChanges,
  type DeliveryOutcome,
} from "./deliver-document-changes.helper";
import { type CollaborationTicketAfterLeavingActionResult } from "~/packages/documents/documents";

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "5f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f";
const GENERATION = "11111111-2222-4333-8444-555555555555";

const ticket = (): Promise<CollaborationTicketAfterLeavingActionResult> =>
  Promise.resolve({
    status: "success",
    data: {
      ticket: "T",
      url: "ws://localhost:3001/collaboration",
      access: "owner",
      userId: USER_ID,
      generation: GENERATION,
    },
  });

const makeDocuments = (): { client: Y.Doc; room: FakeCollaborationRoom } => {
  const client = new Y.Doc();
  const paragraph = new Y.XmlElement("paragraph");

  paragraph.insert(0, [new Y.XmlText("Hello")]);
  client.getXmlFragment("default").insert(0, [paragraph]);

  const roomDoc = new Y.Doc();

  Y.applyUpdate(roomDoc, Y.encodeStateAsUpdate(client));

  return { client, room: new FakeCollaborationRoom(roomDoc) };
};

const run = async (options: {
  getTicket?: typeof ticket;
  onSynced?: (client: Y.Doc) => void;
  room: FakeCollaborationRoom;
  client: Y.Doc;
  timeout?: number;
}): Promise<DeliveryOutcome> => {
  const generation: CollaborationGeneration = { current: null };

  return await new Promise<DeliveryOutcome>((resolve) => {
    deliverDocumentChanges({
      access: "owner",
      document: options.client,
      documentId: DOCUMENT_ID,
      generation,
      getTicket: options.getTicket ?? ticket,
      knownClientIds: new Set([options.client.clientID]),
      pendingChanges: createPendingChanges(),
      userId: USER_ID,
      WebSocketPolyfill: options.room.createSocket(),
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
      onSynced: () => {
        options.onSynced?.(options.client);
      },
      onEnd: resolve,
    });
  });
};

const append = (client: Y.Doc): void => {
  const paragraph = new Y.XmlElement("paragraph");

  paragraph.insert(0, [new Y.XmlText("Added")]);
  client.getXmlFragment("default").insert(1, [paragraph]);
};

describe("deliverDocumentChanges", () => {
  it("makes the changes of onSynced after the first sync and closes on the ack", async () => {
    const { client, room } = makeDocuments();
    const outcome = await run({ client, room, onSynced: append });

    expect(outcome).toEqual({ status: "saved" });
    expect(room.doc.getXmlFragment("default").toString()).toBe(
      "<paragraph>Hello</paragraph><paragraph>Added</paragraph>",
    );
    expect(room.urls).toEqual([
      `ws://localhost:3001/collaboration/yjs/${DOCUMENT_ID}?ticket=T`,
    ]);
  });

  it("asks for the ticket with the schema version", async () => {
    const { client, room } = makeDocuments();
    const getTicket = vi.fn(ticket);

    await run({ client, room, getTicket });

    expect(getTicket).toHaveBeenCalledWith(
      DOCUMENT_ID,
      getDocumentSchemaVersion(),
    );
  });

  it("is saved at once when there is nothing to send", async () => {
    const { client, room } = makeDocuments();

    expect(await run({ client, room })).toEqual({ status: "saved" });
  });

  it("gives up after the timeout when the room never acknowledges", async () => {
    const { client, room } = makeDocuments();

    room.isAcking = false;

    expect(await run({ client, room, onSynced: append, timeout: 80 })).toEqual({
      status: "failed",
      reason: "timeout",
    });
  });

  it("ends with the final status of a refused ticket", async () => {
    const { client, room } = makeDocuments();
    const outcome = await run({
      client,
      room,
      getTicket: () => Promise.resolve({ status: "generation-changed" }),
    });

    expect(outcome).toEqual({ status: "failed", reason: "generation-changed" });
  });

  it("ends with the close code of the room", async () => {
    const { client, room } = makeDocuments();
    const outcome = await run({
      client,
      room,
      onSynced: (doc) => {
        append(doc);
        room.isAcking = false;
        room.closeAll(CollaborationCloseCode.DOCUMENT_TRASHED);
      },
    });

    expect(outcome).toEqual({ status: "failed", reason: "trashed" });
  });
});
