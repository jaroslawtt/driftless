import {
  CollaborationCloseCode,
  CollaborationYjsMessageType,
  getDocumentSchemaVersion,
} from "@shared/index";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { type CollaborationConnectionState } from "../types/types";
import {
  type CollaborationConnection,
  type CollaborationGeneration,
  createCollaborationConnection,
  createPendingChanges,
} from "./create-collaboration-connection.helper";
import { LOCAL_COPY_ORIGIN } from "~/libs/packages/local-copies/local-copies";
import {
  type CollaborationTicketActionResult,
  type CollaborationTicketAfterLeavingActionResult,
} from "~/packages/documents/documents";

// jsdom не открывает websocket: FakeSocket — то, что видит провайдер, а
// Room — сервер комнаты в памяти (y-protocols, как backend): sync step 1
// при входе, ответ на sync step 1 клиента, ack со своим state vector после
// каждой принятой правки. Сообщения сервера копятся в очереди и доходят до
// клиента по deliver(), в том порядке, в котором их отправил бы backend:
// его sync step 1 уходит при входе, раньше ответа на step 1 клиента.

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const URL_BASE = "ws://localhost:3001/collaboration";
const USER_ID = "5f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f";
const GENERATION = "11111111-2222-4333-8444-555555555555";
const OTHER_GENERATION = "99999999-8888-4777-8666-555555555555";

const encode = (write: (encoder: encoding.Encoder) => void): Uint8Array => {
  const encoder = encoding.createEncoder();

  write(encoder);

  return encoding.toUint8Array(encoder);
};

class Room {
  public readonly doc: Y.Doc;

  // Обновления от клиентов, которые комната приняла.
  public readonly received: Uint8Array[] = [];

  public isAcking = true;

  public constructor(doc: Y.Doc) {
    this.doc = doc;
  }

  public join(socket: FakeSocket): void {
    socket.queue(
      encode((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
        syncProtocol.writeSyncStep1(encoder, this.doc);
      }),
    );
  }

  public receive(socket: FakeSocket, message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    const type = decoding.readVarUint(decoder);

    if (type !== CollaborationYjsMessageType.SYNC) {
      return;
    }

    const syncType = decoding.readVarUint(decoder);
    const payload = decoding.readVarUint8Array(decoder);

    if (syncType === syncProtocol.messageYjsSyncStep1) {
      socket.queue(
        encode((encoder) => {
          encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
          syncProtocol.writeSyncStep2(encoder, this.doc, payload);
        }),
      );

      return;
    }

    this.received.push(payload);
    Y.applyUpdate(this.doc, payload);

    if (this.isAcking) {
      this.ack(socket);
    }
  }

  // Правка другого клиента: комната применяет её и рассылает остальным, без
  // ack (ack получает только автор).
  public relay(socket: FakeSocket, change: (doc: Y.Doc) => void): void {
    const other = new Y.Doc();

    Y.applyUpdate(other, Y.encodeStateAsUpdate(this.doc));

    const before = Y.encodeStateVector(this.doc);

    change(other);

    const update = Y.encodeStateAsUpdate(other, before);

    Y.applyUpdate(this.doc, update);
    socket.queue(
      encode((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
        syncProtocol.writeUpdate(encoder, update);
      }),
    );
  }

  public ack(socket: FakeSocket): void {
    socket.queue(
      encode((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.ACK);
        encoding.writeVarUint8Array(encoder, Y.encodeStateVector(this.doc));
      }),
    );
  }
}

class FakeSocket {
  public static readonly OPEN = 1;

  public static instances: FakeSocket[] = [];

  public static room: null | Room = null;

  public readonly OPEN = 1;

  public binaryType = "blob";

  public readyState = 0;

  public readonly url: string;

  public onclose: ((event: { code: number; reason: string }) => void) | null =
    null;

  public onerror: ((event: unknown) => void) | null = null;

  public onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;

  public onopen: (() => void) | null = null;

  // Присутствие из последнего awareness-сообщения клиента.
  public lastAwareness: Map<number, Record<string, unknown>> | null = null;

  // Сообщения клиента: [тип, тип sync] каждого.
  public readonly sent: number[][] = [];

  private readonly inbox: Uint8Array[] = [];

  public constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  public close(): void {
    this.readyState = 3;
  }

  // Сервер принял соединение: вход в комнату, потом open у клиента.
  public open(): void {
    this.readyState = 1;
    FakeSocket.room?.join(this);
    this.onopen?.();
  }

  public queue(message: Uint8Array): void {
    this.inbox.push(message);
  }

  public deliver(): void {
    while (this.inbox.length > 0) {
      const message = this.inbox.shift();

      if (message !== undefined) {
        this.onmessage?.({ data: message.slice().buffer });
      }
    }
  }

  public send(data: ArrayBuffer | Uint8Array): void {
    const message = new Uint8Array(data);
    const decoder = decoding.createDecoder(message);
    const type = decoding.readVarUint(decoder);

    if (type === CollaborationYjsMessageType.AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      const remote = new Awareness(new Y.Doc());

      remote.setLocalState(null);
      applyAwarenessUpdate(remote, update, null);
      this.lastAwareness = remote.getStates();
    }

    this.sent.push(
      type === CollaborationYjsMessageType.SYNC
        ? [type, decoding.readVarUint(decoder)]
        : [type],
    );
    FakeSocket.room?.receive(this, message);
  }

  public serverClose(code: number): void {
    this.readyState = 3;
    this.onclose?.({ code, reason: "" });
  }
}

const getLastSocket = (): FakeSocket => {
  const socket = FakeSocket.instances.at(-1);

  if (socket === undefined) {
    throw new Error("Сокета нет");
  }

  return socket;
};

// Комната с документом «Hello»: клиент Y.Doc сервера — свой у каждой
// сборки, как у комнаты, построенной из JSON заново.
const createRoomDoc = (): Y.Doc => {
  const doc = new Y.Doc();
  const paragraph = new Y.XmlElement("paragraph");

  paragraph.insert(0, [new Y.XmlText("Hello")]);
  doc.getXmlFragment("default").insert(0, [paragraph]);

  return doc;
};

const getText = (doc: Y.Doc): string => {
  return doc.getXmlFragment("default").toString();
};

let tickets = 0;
let access: "editor" | "owner" | "viewer" = "editor";
// Пользователь, которому backend выдал ticket: сессия cookie.
let ticketUserId = USER_ID;
// The generation the backend issues tickets for (ADR-0017, decision 6).
let ticketGeneration = GENERATION;
let ticketResult: (() => CollaborationTicketAfterLeavingActionResult) | null =
  null;
const getTicket = vi.fn(
  (): Promise<CollaborationTicketAfterLeavingActionResult> =>
    Promise.resolve(
      ticketResult?.() ?? {
        status: "success",
        data: {
          ticket: `T${String((tickets += 1))}`,
          url: URL_BASE,
          access,
          userId: ticketUserId,
          generation: ticketGeneration,
        },
      },
    ),
);
const onAccessChange = vi.fn();
const onCommentNotice = vi.fn();
const onCommentsResync = vi.fn();
let states: CollaborationConnectionState[] = [];
// Свои правки и подтверждения сервера: живут рядом с Y.Doc страницы.
let pendingChanges = createPendingChanges();
// Клиенты, которых страница видела в состоянии сервера: тоже рядом с Y.Doc.
let knownClientIds = new Set<number>();
// The page's generation, next to its Y.Doc like the two above.
let generation: CollaborationGeneration = { current: null };
const onGeneration = vi.fn();
let connection: CollaborationConnection | null = null;
let clientDoc = new Y.Doc();

const getStatus = (): string | undefined => states.at(-1)?.status;

// Присутствие страницы: живёт рядом с Y.Doc, соединение его не уничтожает.
let pageAwareness: Awareness | null = null;

const start = (
  pageAccess: "editor" | "owner" | "viewer" = "editor",
  changes = pendingChanges,
  presence: "none" | "page" = "page",
  hasCommentHandlers = true,
): CollaborationConnection => {
  pageAwareness ??= new Awareness(clientDoc);
  connection = createCollaborationConnection({
    documentId: DOCUMENT_ID,
    document: clientDoc,
    access: pageAccess,
    pendingChanges: changes,
    awareness: presence === "page" ? pageAwareness : null,
    knownClientIds,
    generation,
    onGeneration,
    userId: USER_ID,
    getTicket,
    onStateChange: (state) => {
      states.push(state);
    },
    onAccessChange,
    ...(hasCommentHandlers ? { onCommentNotice, onCommentsResync } : {}),
    WebSocketPolyfill: FakeSocket as unknown as typeof WebSocket,
  });
  connection.connect();

  return connection;
};

// Ticket запрошен, сокет создан и принят сервером, сообщения доставлены.
const openSocket = async (): Promise<FakeSocket> => {
  await vi.advanceTimersByTimeAsync(0);

  const socket = getLastSocket();

  socket.open();
  socket.deliver();

  return socket;
};

// Только удаление: state vector Y.Doc от него не меняется, меняется лишь
// набор удалений.
const deleteInClient = (length: number): void => {
  const paragraph = clientDoc.getXmlFragment("default").get(0);

  if (!(paragraph instanceof Y.XmlElement)) {
    throw new Error("Нет абзаца");
  }

  const line = paragraph.get(0);

  if (!(line instanceof Y.XmlText)) {
    throw new Error("Нет текста");
  }

  line.delete(0, length);
};

const typeInClient = (text: string): void => {
  const paragraph = clientDoc.getXmlFragment("default").get(0);

  if (!(paragraph instanceof Y.XmlElement)) {
    throw new Error("Нет абзаца");
  }

  const line = paragraph.get(0);

  if (!(line instanceof Y.XmlText)) {
    throw new Error("Нет текста");
  }

  line.insert(line.length, text);
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  FakeSocket.room = new Room(createRoomDoc());
  tickets = 0;
  access = "editor";
  ticketUserId = USER_ID;
  ticketGeneration = GENERATION;
  ticketResult = null;
  states = [];
  clientDoc = new Y.Doc();
  pendingChanges = createPendingChanges();
  knownClientIds = new Set<number>();
  generation = { current: null };
});

afterEach(() => {
  connection?.destroy();
  connection = null;
  pageAwareness?.destroy();
  pageAwareness = null;
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("createCollaborationConnection", () => {
  it("ticket с версией схемы, адрес /yjs/<id>?ticket=…; после синхронизации — Saved", async () => {
    start();

    expect(getStatus()).toBe("connecting");

    const socket = await openSocket();

    expect(getTicket).toHaveBeenCalledWith(
      DOCUMENT_ID,
      getDocumentSchemaVersion(),
    );
    expect(socket.url).toBe(`${URL_BASE}/yjs/${DOCUMENT_ID}?ticket=T1`);
    expect(socket.binaryType).toBe("arraybuffer");
    expect(getText(clientDoc)).toBe("<paragraph>Hello</paragraph>");
    expect(states.at(-1)).toEqual({
      status: "saved",
      isSynced: true,
      hasUnconfirmedChanges: false,
      hasChanged: false,
    });
  });

  it("правка без ack — Saving…, ack сервера — Saved", async () => {
    start();

    const socket = await openSocket();

    FakeSocket.room!.isAcking = false;
    typeInClient(" world");

    expect(states.at(-1)).toMatchObject({
      status: "saving",
      hasUnconfirmedChanges: true,
      hasChanged: true,
    });

    FakeSocket.room!.ack(socket);
    socket.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
    expect(getText(FakeSocket.room!.doc)).toBe(
      "<paragraph>Hello world</paragraph>",
    );
  });

  it("обрыв — Offline; каждая попытка берёт новый ticket; правка без связи доходит после", async () => {
    start();

    const first = await openSocket();

    first.serverClose(1006);
    typeInClient("!");

    expect(states.at(-1)).toMatchObject({
      status: "offline",
      hasUnconfirmedChanges: true,
    });

    await vi.advanceTimersByTimeAsync(200);

    const second = getLastSocket();

    expect(second).not.toBe(first);
    expect(second.url).toBe(`${URL_BASE}/yjs/${DOCUMENT_ID}?ticket=T2`);

    second.open();
    second.deliver();

    expect(getStatus()).toBe("saved");
    expect(getText(FakeSocket.room!.doc)).toBe("<paragraph>Hello!</paragraph>");
  });

  it.each([
    [CollaborationCloseCode.ROLE_CHANGED],
    [CollaborationCloseCode.SERVER_RESTART],
    [CollaborationCloseCode.SESSION_ENDED],
  ])("код %i — новая попытка с новым ticket", async (code) => {
    start();

    const socket = await openSocket();

    socket.serverClose(code);
    await vi.advanceTimersByTimeAsync(2500);

    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(getLastSocket()).not.toBe(socket);
  });

  it.each([
    [CollaborationCloseCode.CANNOT_OPEN, "cannot-open"],
    [CollaborationCloseCode.ACCESS_REVOKED, "access-revoked"],
    [CollaborationCloseCode.DOCUMENT_DELETED, "deleted"],
    [CollaborationCloseCode.DOCUMENT_TRASHED, "trashed"],
    [CollaborationCloseCode.PROTOCOL_CONFLICT, "protocol-conflict"],
    [CollaborationCloseCode.DOCUMENT_TOO_LARGE, "too-large"],
    [CollaborationCloseCode.INVALID_CHANGE, "invalid-change"],
    [CollaborationCloseCode.SCHEMA_MISMATCH, "schema-mismatch"],
    [CollaborationCloseCode.RATE_LIMITED, "rate-limited"],
    [CollaborationCloseCode.GENERATION_CHANGED, "generation-changed"],
    [CollaborationCloseCode.CLIENT_UPDATE_REQUIRED, "update-required"],
    [4499, "closed"],
  ])(
    "код %i — конечное состояние %s, новых попыток нет",
    async (code, status) => {
      start();

      const socket = await openSocket();

      socket.serverClose(code);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(getStatus()).toBe(status);
      expect(getTicket).toHaveBeenCalledTimes(1);
      expect(FakeSocket.instances).toEqual([socket]);
    },
  );

  it("the first ticket names the generation: onGeneration runs once before the socket opens, later tickets ask for it", async () => {
    const order: string[] = [];

    onGeneration.mockImplementation(() => {
      order.push(`generation:${String(FakeSocket.instances.length)}`);
    });
    start();

    const first = await openSocket();

    expect(generation.current).toBe(GENERATION);
    expect(onGeneration).toHaveBeenCalledExactlyOnceWith(GENERATION);
    // No socket existed yet when the page was told.
    expect(order).toEqual(["generation:0"]);
    expect(getTicket).toHaveBeenNthCalledWith(
      1,
      DOCUMENT_ID,
      getDocumentSchemaVersion(),
    );

    first.serverClose(1006);
    await vi.advanceTimersByTimeAsync(200);

    expect(getTicket).toHaveBeenNthCalledWith(
      2,
      DOCUMENT_ID,
      getDocumentSchemaVersion(),
      GENERATION,
    );
    expect(onGeneration).toHaveBeenCalledTimes(1);
  });

  it("a ticket of another generation than the page's: generation-changed, no socket, nothing sent", async () => {
    start();

    const first = await openSocket();

    typeInClient("!");
    first.serverClose(1006);
    ticketGeneration = OTHER_GENERATION;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(getStatus()).toBe("generation-changed");
    expect(FakeSocket.instances).toEqual([first]);
    expect(generation.current).toBe(GENERATION);
    expect(getTicket).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["generation-changed", "generation-changed"],
    ["update-required", "update-required"],
  ] as const)(
    "the ticket action's %s is final: no retry, no socket",
    async (result, status) => {
      ticketResult = (): CollaborationTicketActionResult => ({
        status: result,
      });
      start();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(getStatus()).toBe(status);
      expect(getTicket).toHaveBeenCalledTimes(1);
      expect(FakeSocket.instances).toEqual([]);
      expect(onGeneration).not.toHaveBeenCalled();
    },
  );

  it("4411 after changes: Saving stays out, no reconnect, the Y.Doc is not offered to a new room", async () => {
    start();

    const socket = await openSocket();

    FakeSocket.room!.isAcking = false;
    typeInClient("!");
    expect(getStatus()).toBe("saving");

    socket.serverClose(CollaborationCloseCode.GENERATION_CHANGED);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(getStatus()).toBe("generation-changed");
    expect(getStatus()).not.toBe("saved");
    expect(getTicket).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances).toEqual([socket]);
  });

  it("ticket с другой ролью — onAccessChange, соединения нет", async () => {
    start();

    const socket = await openSocket();

    access = "viewer";
    socket.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(2500);

    expect(onAccessChange).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances).toEqual([socket]);
  });

  it("ticket — 404: unavailable; ошибка action — новая попытка", async () => {
    ticketResult = (): CollaborationTicketActionResult => ({
      status: "error",
      message: "Down",
    });
    start();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toEqual([]);

    ticketResult = (): CollaborationTicketActionResult => ({
      status: "not-found",
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(getStatus()).toBe("unavailable");
  });

  it("первая синхронизация дольше 5 s — Offline поверх статичного текста", async () => {
    ticketResult = (): CollaborationTicketActionResult => ({
      status: "error",
      message: "Down",
    });
    start();
    await vi.advanceTimersByTimeAsync(4999);

    expect(getStatus()).toBe("connecting");

    await vi.advanceTimersByTimeAsync(1);

    expect(states.at(-1)).toMatchObject({ status: "offline", isSynced: false });
  });

  it("комната пересобрана из JSON: клиент не шлёт свой Y.Doc и останавливается", async () => {
    start();

    const first = await openSocket();

    first.serverClose(1006);
    typeInClient("!");
    // Та же «Hello», но построенная заново: другие структуры.
    FakeSocket.room = new Room(createRoomDoc());
    await vi.advanceTimersByTimeAsync(200);

    const second = getLastSocket();

    second.open();
    second.deliver();

    expect(getStatus()).toBe("reloaded-elsewhere");
    // Только sync step 1 при открытии: ни step 2, ни update.
    expect(
      second.sent.filter(([type]) => type === CollaborationYjsMessageType.SYNC),
    ).toEqual([
      [CollaborationYjsMessageType.SYNC, syncProtocol.messageYjsSyncStep1],
    ]);
    expect(FakeSocket.room.received).toEqual([]);
    expect(getText(FakeSocket.room.doc)).toBe("<paragraph>Hello</paragraph>");
    expect(getText(clientDoc)).toBe("<paragraph>Hello!</paragraph>");

    await vi.advanceTimersByTimeAsync(10_000);

    expect(getTicket).toHaveBeenCalledTimes(2);
  });

  // Страницу покинули до ack: её соединение закрыто, правки досылает новое
  // соединение на том же Y.Doc (sendAfterLeaving). Комната к этому моменту
  // пересобрана из JSON — новое соединение узнаёт это по клиентам, которых
  // видело прежнее, и не шлёт свой Y.Doc.
  it("новое соединение на том же Y.Doc отказывает пересобранной комнате, как прежнее", async () => {
    const page = start();

    await openSocket();
    page.destroy();
    typeInClient("!");
    FakeSocket.room = new Room(createRoomDoc());

    start();

    const second = await openSocket();

    expect(getStatus()).toBe("reloaded-elsewhere");
    expect(
      second.sent.filter(([type]) => type === CollaborationYjsMessageType.SYNC),
    ).toEqual([
      [CollaborationYjsMessageType.SYNC, syncProtocol.messageYjsSyncStep1],
    ]);
    expect(FakeSocket.room.received).toEqual([]);
    expect(getText(FakeSocket.room.doc)).toBe("<paragraph>Hello</paragraph>");
  });

  it("fail(content-error) — конечное состояние, соединение закрыто", async () => {
    const current = start();

    await openSocket();
    current.fail("content-error");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(getStatus()).toBe("content-error");
    expect(getTicket).toHaveBeenCalledTimes(1);
  });

  it("присутствие уходит не чаще 10 раз в секунду, последнее состояние доходит", async () => {
    const current = start();
    const socket = await openSocket();
    const getAwarenessMessages = (): number[][] => {
      return socket.sent.filter(
        ([type]) => type === CollaborationYjsMessageType.AWARENESS,
      );
    };
    const before = getAwarenessMessages().length;

    // Курсор двигается каждые 10 ms в течение секунды.
    for (let step = 1; step <= 100; step += 1) {
      current.awareness.setLocalStateField("cursor", step);
      await vi.advanceTimersByTimeAsync(10);
    }

    await vi.advanceTimersByTimeAsync(100);

    const sent = getAwarenessMessages().length - before;

    expect(sent).toBeGreaterThanOrEqual(9);
    expect(sent).toBeLessThanOrEqual(11);
    expect(socket.lastAwareness?.get(clientDoc.clientID)).toMatchObject({
      cursor: 100,
    });
  });
  it("чужая правка от сервера (без ack) — Saved, неподтверждённых правок нет", async () => {
    start();

    const socket = await openSocket();

    FakeSocket.room!.relay(socket, (doc) => {
      const line = doc.getXmlFragment("default").get(0);

      if (line instanceof Y.XmlElement) {
        const text = line.get(0);

        if (text instanceof Y.XmlText) {
          text.insert(0, "Theirs ");
        }
      }
    });
    socket.deliver();

    expect(getText(clientDoc)).toBe("<paragraph>Theirs Hello</paragraph>");
    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
      hasChanged: true,
    });
  });

  it("viewer: даже изменённый локально Y.Doc не даёт Saving… и неподтверждённых правок", async () => {
    access = "viewer";
    start("viewer");
    await openSocket();
    FakeSocket.room!.isAcking = false;
    // Так y-tiptap удаляет у viewer'а элемент, который ProseMirror не
    // строит: сервер такое обновление viewer'а отбрасывает.
    typeInClient("?");

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
  });

  it("закрытие сторожем provider'а (30 s без сообщений) — ровно один новый сокет, с новым ticket", async () => {
    const current = start();
    const first = await openSocket();

    // lib0 читает время через Date.now, взятый при импорте, и поддельные
    // таймеры его не двигают: «последнее сообщение» сдвигается в прошлое
    // вручную, а интервал сторожа (3 s) — поддельный.
    current.provider.wsLastMessageReceived = 0;
    // Новый ticket идёт дольше, чем пауза y-websocket (200 ms): его
    // собственный setupWS успел бы открыть сокет со старым ticket.
    getTicket.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              status: "success",
              data: {
                ticket: "T2",
                url: URL_BASE,
                access: "editor",
                userId: USER_ID,
                generation: GENERATION,
              },
            });
          }, 500);
        }),
    );
    await vi.advanceTimersByTimeAsync(3000);
    await vi.advanceTimersByTimeAsync(3000);

    expect(FakeSocket.instances).toHaveLength(2);
    expect(getLastSocket()).not.toBe(first);
    expect(getLastSocket().url).toBe(
      `${URL_BASE}/yjs/${DOCUMENT_ID}?ticket=T2`,
    );
  });

  it("паузы между попытками: 100, 200, 400 … 2500 ms; после синхронизации снова 100", async () => {
    ticketResult = (): CollaborationTicketActionResult => ({
      status: "error",
      message: "Down",
    });
    start();
    await vi.advanceTimersByTimeAsync(0);

    const delays = [100, 200, 400, 800, 1600, 2500, 2500];

    for (const [index, delay] of delays.entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(getTicket).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(getTicket).toHaveBeenCalledTimes(index + 2);
    }

    ticketResult = null;
    await vi.advanceTimersByTimeAsync(2500);

    const socket = getLastSocket();

    socket.open();
    socket.deliver();
    expect(getStatus()).toBe("saved");

    const calls = getTicket.mock.calls.length;

    socket.serverClose(1006);
    await vi.advanceTimersByTimeAsync(99);
    expect(getTicket).toHaveBeenCalledTimes(calls);
    await vi.advanceTimersByTimeAsync(1);
    expect(getTicket).toHaveBeenCalledTimes(calls + 1);
  });

  // Collaboration/05, пункт 5 среза: editor'а понизили, пока его правка
  // шла; комната закрыла её 4000 вместо того, чтобы молча отбросить.
  it("правка без ack, сервер закрыл 4000, ticket — viewer: не Saving… навсегда, а onAccessChange и через 5 s access-changed", async () => {
    start();

    const socket = await openSocket();

    FakeSocket.room!.isAcking = false;
    typeInClient(" lowered");

    expect(getStatus()).toBe("saving");

    access = "viewer";
    socket.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(200);

    expect(onAccessChange).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);

    expect(getStatus()).toBe("access-changed");
    expect(FakeSocket.instances).toEqual([socket]);
  });

  it("4000 дважды подряд, а ticket оба раза с той же ролью: access-changed вместо бесконечных попыток", async () => {
    access = "viewer";
    // Правки viewer'а комната не подтверждает никогда.
    FakeSocket.room!.isAcking = false;
    start("viewer");

    const first = await openSocket();

    first.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(200);

    // Первый раз — обычная новая попытка: роль могли сменить и вернуть.
    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(getStatus()).not.toBe("access-changed");

    const second = await openSocket();

    expect(second).not.toBe(first);

    second.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(getStatus()).toBe("access-changed");
    expect(getTicket).toHaveBeenCalledTimes(3);
    expect(FakeSocket.instances).toEqual([first, second]);
    expect(onAccessChange).not.toHaveBeenCalled();
  });

  // Ревью PR #46: «подряд» — без принятой правки между ними. Ack значит,
  // что комната берёт правки этой вкладки; sync для этого не годится: он
  // приходит раньше, чем комната закроет правку viewer'а.
  it("4000, затем ack принятой правки, затем снова 4000 с той же ролью — новая попытка, не access-changed", async () => {
    start();

    const first = await openSocket();

    first.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(200);

    const second = await openSocket();

    typeInClient(" accepted");
    second.deliver();

    expect(getStatus()).toBe("saved");

    second.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(2500);

    expect(getStatus()).not.toBe("access-changed");
    expect(getTicket).toHaveBeenCalledTimes(3);
    expect(FakeSocket.instances).toHaveLength(3);
  });

  it("ticket выдан другому пользователю (в браузере вошёл другой) — session-changed, сокета нет", async () => {
    start();

    const socket = await openSocket();

    ticketUserId = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    socket.serverClose(CollaborationCloseCode.SESSION_ENDED);
    await vi.advanceTimersByTimeAsync(200);

    expect(getStatus()).toBe("session-changed");
    expect(FakeSocket.instances).toEqual([socket]);
    expect(onAccessChange).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10_000);

    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(FakeSocket.instances).toEqual([socket]);
  });

  it("ticket с другой ролью, а страница так и не пересобралась — через 5 s access-changed с Reload", async () => {
    start();

    const socket = await openSocket();

    access = "viewer";
    socket.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(200);

    expect(onAccessChange).toHaveBeenCalledTimes(1);
    expect(getStatus()).not.toBe("access-changed");

    await vi.advanceTimersByTimeAsync(5000);

    expect(getStatus()).toBe("access-changed");
    expect(FakeSocket.instances).toEqual([socket]);
  });
  it("только удаление без связи — неподтверждённая правка; после переподключения и ack — Saved, удаление на сервере", async () => {
    start();

    const first = await openSocket();

    first.serverClose(1006);

    const before = Y.encodeStateVector(clientDoc);

    deleteInClient(2);

    // Состояние Y.Doc не сдвинулось: сравнение state vector'ов удаления не
    // видит.
    expect(Y.encodeStateVector(clientDoc)).toEqual(before);
    expect(states.at(-1)).toMatchObject({
      status: "offline",
      hasUnconfirmedChanges: true,
    });

    await vi.advanceTimersByTimeAsync(200);

    const second = getLastSocket();

    second.open();
    second.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
    expect(getText(FakeSocket.room!.doc)).toBe("<paragraph>llo</paragraph>");
  });

  it("удаление, отправленное за правкой в полёте, неподтверждено до своего ack", async () => {
    start();

    const socket = await openSocket();

    FakeSocket.room!.isAcking = false;
    typeInClient("!");
    deleteInClient(1);
    // Ack на первую правку: состояние сервера уже содержит обе, но второе
    // сообщение ещё не подтверждено.
    FakeSocket.room!.ack(socket);
    socket.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saving",
      hasUnconfirmedChanges: true,
    });

    FakeSocket.room!.ack(socket);
    socket.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
  });

  it("Yjs сменил clientID посреди работы — правка под новым id тоже ждёт ack", async () => {
    const current = start();
    const socket = await openSocket();
    const firstId = clientDoc.clientID;

    // Чужая правка под тем же clientID: Yjs считает id занятым и выдаёт
    // этому Y.Doc новый.
    FakeSocket.room!.relay(socket, (doc) => {
      doc.clientID = firstId;
      doc.getXmlFragment("default").insert(1, [new Y.XmlElement("paragraph")]);
    });
    socket.deliver();

    expect(clientDoc.clientID).not.toBe(firstId);

    FakeSocket.room!.isAcking = false;
    typeInClient("!");

    expect(states.at(-1)).toMatchObject({ hasUnconfirmedChanges: true });

    FakeSocket.room!.ack(socket);
    socket.deliver();

    expect(states.at(-1)).toMatchObject({ hasUnconfirmedChanges: false });
    // y-websocket снимает присутствие по doc.clientID, а awareness помнит
    // прежний id: вернуть его, чтобы destroy() не упал в самом y-websocket.
    clientDoc.clientID = current.awareness.clientID;
  });

  it("новое соединение на том же Y.Doc помнит неподтверждённые правки прежнего", async () => {
    const changes = pendingChanges;
    const first = start("editor", changes);

    await openSocket();
    FakeSocket.room!.isAcking = false;
    typeInClient("!");
    first.destroy();
    connection = null;
    states = [];

    start("editor", changes);

    const socket = await openSocket();

    expect(states.at(-1)).toMatchObject({
      status: "saving",
      hasUnconfirmedChanges: true,
    });

    FakeSocket.room!.ack(socket);
    socket.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
  });

  // Новый документ (collaboration/03): комната начинается с состояния,
  // ушедшего в POST /documents, а правка, сделанная, пока запрос шёл, есть
  // только в Y.Doc вкладки. Страница посчитала обе и подтвердила первую
  // ответом POST.
  it("новый документ: правка, сделанная до соединения, неподтверждена ещё до синхронизации и доходит с ней", async () => {
    clientDoc = createRoomDoc();

    const posted = new Y.Doc();

    Y.applyUpdate(posted, Y.encodeStateAsUpdate(clientDoc));
    FakeSocket.room = new Room(posted);
    typeInClient(" world");
    pendingChanges.made = 2;
    pendingChanges.confirmed = 1;
    access = "owner";

    start("owner");

    // Закрытие вкладки спрашивает уже сейчас: правку несёт только эта
    // вкладка.
    expect(states.at(-1)).toMatchObject({
      status: "connecting",
      hasUnconfirmedChanges: true,
    });

    const socket = await openSocket();

    socket.deliver();

    expect(states.at(-1)).toMatchObject({
      status: "saved",
      hasUnconfirmedChanges: false,
    });
    expect(getText(FakeSocket.room.doc)).toBe(
      "<paragraph>Hello world</paragraph>",
    );
  });

  // Досылающее соединение (sendAfterLeaving) закрывается в onAccessChange:
  // таймер на 5 s, поставленный после этого, destroy уже не снимет.
  it("destroy внутри onAccessChange — таймера access-changed нет", async () => {
    access = "viewer";
    onAccessChange.mockImplementationOnce(() => {
      connection?.destroy();
      connection = null;
    });
    start();
    await vi.advanceTimersByTimeAsync(0);

    expect(onAccessChange).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(states.map(({ status }) => status)).not.toContain("access-changed");
  });

  // Ticket досылающего соединения не уводит страницу на вход: без сессии он
  // отвечает unauthorized, и соединение закрывается, не пробуя снова.
  it("ticket unauthorized — конечное состояние, новых попыток нет", async () => {
    ticketResult = (): CollaborationTicketAfterLeavingActionResult => ({
      status: "unauthorized",
    });
    start();
    await vi.advanceTimersByTimeAsync(0);

    expect(getStatus()).toBe("unavailable");
    expect(FakeSocket.instances).toEqual([]);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(getTicket).toHaveBeenCalledOnce();
  });

  it("destroy до истечения 5 s после смены роли — access-changed не наступает", async () => {
    const current = start();
    const socket = await openSocket();

    access = "viewer";
    socket.serverClose(CollaborationCloseCode.ROLE_CHANGED);
    await vi.advanceTimersByTimeAsync(200);
    current.destroy();
    connection = null;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(states.map(({ status }) => status)).not.toContain("access-changed");
  });
});

// Тикет collaboration/04: присутствие страницы общее для всех её соединений.
describe("createCollaborationConnection: присутствие", () => {
  const getAwarenessCount = (socket: FakeSocket): number => {
    return socket.sent.filter(
      ([type]) => type === CollaborationYjsMessageType.AWARENESS,
    ).length;
  };

  it("чужое присутствие из комнаты обратно не уходит, своё — уходит", async () => {
    const current = start();
    const socket = await openSocket();
    const other = new Awareness(new Y.Doc());

    other.setLocalState({ cursor: 1, user: { name: "Grace" } });
    await vi.advanceTimersByTimeAsync(200);

    const before = getAwarenessCount(socket);

    applyAwarenessUpdate(
      current.awareness,
      encodeAwarenessUpdate(other, [other.clientID]),
      current.provider,
    );
    await vi.advanceTimersByTimeAsync(200);

    expect(current.awareness.getStates().has(other.clientID)).toBe(true);
    expect(getAwarenessCount(socket)).toBe(before);

    current.awareness.setLocalStateField("cursor", 5);
    await vi.advanceTimersByTimeAsync(200);

    expect(getAwarenessCount(socket)).toBe(before + 1);
    expect([...(socket.lastAwareness?.keys() ?? [])]).toEqual([
      current.awareness.clientID,
    ]);
    other.destroy();
  });

  // Collaboration/05, проверка в браузере: после перезапуска backend (1012)
  // комната новая и ставит часы присутствия заново, с 1, а страница помнила
  // часы прежней комнаты и молча отбрасывала чужое присутствие.
  it("после переподключения чужое присутствие с часами новой комнаты снова видно", async () => {
    const current = start();
    const first = await openSocket();
    const awarenessMessage = (awareness: Awareness): Uint8Array => {
      const encoder = encoding.createEncoder();

      encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        encodeAwarenessUpdate(awareness, [awareness.clientID]),
      );

      return encoding.toUint8Array(encoder);
    };
    const before = new Awareness(new Y.Doc());

    for (let cursor = 0; cursor < 5; cursor += 1) {
      before.setLocalState({ cursor, user: { name: "Grace" } });
    }

    first.queue(awarenessMessage(before));
    first.deliver();

    expect(current.awareness.getStates().has(before.clientID)).toBe(true);

    first.serverClose(CollaborationCloseCode.SERVER_RESTART);

    expect(current.awareness.getStates().has(before.clientID)).toBe(false);

    await vi.advanceTimersByTimeAsync(2500);

    const second = getLastSocket();

    second.open();
    second.deliver();

    // Та же вкладка Grace, часы новой комнаты — с начала.
    const afterDoc = new Y.Doc();

    afterDoc.clientID = before.clientID;

    const after = new Awareness(afterDoc);

    after.setLocalState({ cursor: 9, user: { name: "Grace" } });
    second.queue(awarenessMessage(after));
    second.deliver();

    expect(current.awareness.getStates().get(before.clientID)).toMatchObject({
      cursor: 9,
    });
    before.destroy();
    after.destroy();
  });

  it("соединение без страницы (досылающее правки) не показывает присутствия", async () => {
    const current = start("editor", pendingChanges, "none");
    const socket = await openSocket();

    current.awareness.setLocalStateField("cursor", 1);
    await vi.advanceTimersByTimeAsync(200);

    // Своего состояния нет: ни при открытии, ни после в комнату не уходит
    // ни курсор, ни имя.
    expect(current.awareness).not.toBe(pageAwareness);
    expect(current.awareness.getLocalState()).toBeNull();
    expect(getAwarenessCount(socket)).toBe(0);
  });

  it("соединение без страницы не пересылает состояние вкладки, пришедшее из комнаты", async () => {
    const current = start("editor", pendingChanges, "none");
    const socket = await openSocket();
    // Комната ещё держит состояние ушедшего соединения страницы (его leave
    // не дошёл) и присылает его новому: тот же clientID, что у вкладки.
    const page = new Awareness(clientDoc);

    // Часы комнаты ушли вперёд: состояние новее пустого своего.
    for (let cursor = 1; cursor <= 5; cursor += 1) {
      page.setLocalState({ cursor, user: { id: "u", name: "Ada" } });
    }

    // Сообщение комнаты — через обработчик provider'а, как из сокета.
    const message = encoding.createEncoder();

    encoding.writeVarUint8Array(
      message,
      encodeAwarenessUpdate(page, [page.clientID]),
    );
    current.provider.messageHandlers[CollaborationYjsMessageType.AWARENESS]?.(
      encoding.createEncoder(),
      decoding.createDecoder(encoding.toUint8Array(message)),
      current.provider,
      false,
      CollaborationYjsMessageType.AWARENESS,
    );
    await vi.advanceTimersByTimeAsync(200);

    expect(current.awareness.getLocalState()).toBeNull();
    expect(getAwarenessCount(socket)).toBe(0);
    page.destroy();
  });

  it("закрытое соединение не уничтожает присутствие страницы: следующее отсылает его", async () => {
    const first = start();

    await openSocket();
    pageAwareness?.setLocalStateField("cursor", 3);
    await vi.advanceTimersByTimeAsync(200);
    first.destroy();
    connection = null;

    expect(pageAwareness?.getLocalState()).toMatchObject({ cursor: 3 });

    start();

    const socket = await openSocket();

    expect(socket.lastAwareness?.get(clientDoc.clientID)).toMatchObject({
      cursor: 3,
    });
  });
});

// Локальная копия (ADR-0014, решение 4): страница применяет запись прошлой
// страницы к пустому Y.Doc до создания соединения и считает её сама.
describe("createCollaborationConnection: локальная копия", () => {
  // Запись прошлой страницы: Y.Doc, синхронизированный с комнатой, и правка,
  // которую комната не подтвердила.
  const createCopy = (
    typed: string,
  ): { update: Uint8Array; knownClientIds: number[] } => {
    const previous = new Y.Doc();

    Y.applyUpdate(previous, Y.encodeStateAsUpdate(FakeSocket.room!.doc));

    const paragraph = previous.getXmlFragment("default").get(0);
    const line =
      paragraph instanceof Y.XmlElement ? paragraph.get(0) : undefined;

    if (!(line instanceof Y.XmlText)) {
      throw new Error("Нет текста");
    }

    line.insert(line.length, typed);

    return {
      update: Y.mergeUpdates([Y.encodeStateAsUpdate(previous)]),
      knownClientIds: [FakeSocket.room!.doc.clientID],
    };
  };

  const applyCopy = (copy: {
    update: Uint8Array;
    knownClientIds: number[];
  }): void => {
    Y.applyUpdate(clientDoc, copy.update, LOCAL_COPY_ORIGIN);
    pendingChanges.made += 1;

    for (const client of copy.knownClientIds) {
      knownClientIds.add(client);
    }
  };

  it("Y.Doc из записи на пустом документе после синхронизации равен комнате плюс правки копии; текст не удваивается, правка считается один раз", async () => {
    applyCopy(createCopy(" world"));
    start();

    // Слушатель соединения подписан после применения копии: второго
    // подсчёта нет.
    expect(pendingChanges.made).toBe(1);
    expect(states.at(-1)).toMatchObject({ hasUnconfirmedChanges: true });

    const socket = await openSocket();

    socket.deliver();

    expect(pendingChanges.made).toBe(1);
    expect(getText(FakeSocket.room!.doc)).toBe(
      "<paragraph>Hello world</paragraph>",
    );
    expect(getText(clientDoc)).toBe(getText(FakeSocket.room!.doc));
    expect(Y.encodeStateVector(clientDoc)).toEqual(
      Y.encodeStateVector(FakeSocket.room!.doc),
    );
    expect(getStatus()).toBe("saved");
  });

  it("knownClientIds из записи: комната, пересобранная из JSON, — reloaded-elsewhere, Y.Doc не уходит", async () => {
    const copy = createCopy(" world");

    FakeSocket.room = new Room(createRoomDoc());
    applyCopy(copy);
    start();

    const socket = await openSocket();

    expect(getStatus()).toBe("reloaded-elsewhere");
    expect(FakeSocket.room.received).toHaveLength(0);
    // Только свой sync step 1, ни step 2, ни обновлений.
    expect(
      socket.sent.filter(
        ([type, syncType]) =>
          type === CollaborationYjsMessageType.SYNC &&
          syncType !== syncProtocol.messageYjsSyncStep1,
      ),
    ).toEqual([]);
    expect(getText(FakeSocket.room.doc)).toBe("<paragraph>Hello</paragraph>");
  });
});

describe("createCollaborationConnection: уведомления о комментариях (ADR-0019, тикет comments/03)", () => {
  const THREAD_ID = "00000000-0000-4000-8000-0000000000aa";

  const noticeMessage = (
    threadId: string,
    version: number,
    flags: number,
  ): Uint8Array =>
    encode((encoder) => {
      encoding.writeVarUint(encoder, CollaborationYjsMessageType.COMMENTS);
      encoding.writeVarString(encoder, threadId);
      encoding.writeVarUint(encoder, version);
      encoding.writeVarUint(encoder, flags);
    });

  it("тип 5 разобран, проверен схемой и отдан подписчику; бит 0 — ветка удалена", async () => {
    start();

    const socket = await openSocket();

    socket.queue(noticeMessage(THREAD_ID, 7, 0));
    socket.queue(noticeMessage(THREAD_ID, 8, 1));
    socket.deliver();

    expect(onCommentNotice.mock.calls).toEqual([
      [{ threadId: THREAD_ID, version: 7, deleted: false }],
      [{ threadId: THREAD_ID, version: 8, deleted: true }],
    ]);
    expect(getStatus()).toBe("saved");
  });

  it("нечитаемое сообщение пропущено с одним предупреждением на соединение, соединение живо и синхронизация идёт", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    start();

    const socket = await openSocket();

    // Не UUID; оборванное сообщение.
    socket.queue(noticeMessage("not-a-uuid", 1, 0));
    socket.queue(
      encode((encoder) => {
        encoding.writeVarUint(encoder, CollaborationYjsMessageType.COMMENTS);
        encoding.writeVarString(encoder, THREAD_ID);
      }),
    );
    socket.queue(noticeMessage(THREAD_ID, 2, 0));
    socket.deliver();

    expect(onCommentNotice.mock.calls).toEqual([
      [{ threadId: THREAD_ID, version: 2, deleted: false }],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(socket.readyState).toBe(1);

    typeInClient(" world");

    socket.deliver();

    expect(getText(FakeSocket.room!.doc)).toContain("Hello world");
    expect(getStatus()).toBe("saved");
    warn.mockRestore();
  });

  it("«перечитать всё» — после первой синхронизации и после каждого переподключения", async () => {
    start();

    const first = await openSocket();

    expect(onCommentsResync).toHaveBeenCalledTimes(1);

    first.serverClose(CollaborationCloseCode.SERVER_RESTART);
    await vi.advanceTimersByTimeAsync(2500);

    const second = getLastSocket();

    second.open();
    second.deliver();

    expect(onCommentsResync).toHaveBeenCalledTimes(2);
  });

  it("соединение без обработчиков уведомление пропускает молча и работает", async () => {
    start("editor", pendingChanges, "page", false);

    const socket = await openSocket();

    socket.queue(noticeMessage(THREAD_ID, 1, 0));
    socket.deliver();

    expect(onCommentNotice).not.toHaveBeenCalled();
    expect(getStatus()).toBe("saved");
  });

  it("после destroy уведомление не отдаётся", async () => {
    const current = start();
    const socket = await openSocket();

    current.destroy();
    socket.queue(noticeMessage(THREAD_ID, 1, 0));
    socket.deliver();

    expect(onCommentNotice).not.toHaveBeenCalled();
  });
});
