import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  collaborationTicketAction,
  collaborationTicketAfterLeavingAction,
} from "./collaboration-ticket.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SESSION_TOKEN = "raw-session-token";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const TICKET = "collaboration-ticket-".padEnd(43, "t");
const SCHEMA_VERSION = "1a2b3c4d";
const API = "http://localhost:3001";
const GENERIC = "Something went wrong. Please try again.";
const USER_ID = "5f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f";
const ANSWER = {
  ticket: TICKET,
  expiresAt: "2026-10-06T10:00:30.000Z",
  access: "editor",
  userId: USER_ID,
  // ADR-0017, decision 6: the backend's answer carries the generation, which
  // the page compares and echoes back, and the protocol version.
  generation: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  protocolVersion: 2,
};

const stubFetch = (
  status: number,
  body?: unknown,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status })
        : Response.json(body, { status }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: SESSION_TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("collaborationTicketAction", () => {
  it("POST с сессией и версией схемы; в браузер — ticket, адрес, роль и id пользователя, без expiresAt", async () => {
    const fetchMock = stubFetch(200, ANSWER);

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({
      status: "success",
      data: {
        ticket: TICKET,
        url: "ws://localhost:3001/collaboration",
        access: "editor",
        userId: USER_ID,
        generation: ANSWER.generation,
      },
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`${API}/documents/${DOCUMENT_ID}/collaboration-ticket`);
    expect(init.method).toBe("POST");
    // The generation-aware protocol is named on every ticket; no expected
    // generation until the page knows one.
    expect(JSON.parse(init.body as string)).toEqual({
      schemaVersion: SCHEMA_VERSION,
      protocolVersion: 2,
    });
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${SESSION_TOKEN}`,
    });
  });

  it("sends the page's generation as expectedGeneration", async () => {
    const fetchMock = stubFetch(200, ANSWER);

    await collaborationTicketAction(
      DOCUMENT_ID,
      SCHEMA_VERSION,
      ANSWER.generation,
    );

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(init.body as string)).toEqual({
      schemaVersion: SCHEMA_VERSION,
      protocolVersion: 2,
      expectedGeneration: ANSWER.generation,
    });
  });

  it("a malformed expected generation is refused before any request", async () => {
    const fetchMock = stubFetch(200, ANSWER);

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION, "nope"),
    ).toEqual({ status: "error", message: GENERIC });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("409 is generation-changed and 426 update-required, for both actions", async () => {
    stubFetch(409, { code: "generation-changed", message: "restored" });
    expect(
      await collaborationTicketAction(
        DOCUMENT_ID,
        SCHEMA_VERSION,
        ANSWER.generation,
      ),
    ).toEqual({ status: "generation-changed" });
    expect(
      await collaborationTicketAfterLeavingAction(
        DOCUMENT_ID,
        SCHEMA_VERSION,
        ANSWER.generation,
      ),
    ).toEqual({ status: "generation-changed" });

    stubFetch(426, { code: "client-update-required", message: "update" });
    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "update-required" });
    expect(
      await collaborationTicketAfterLeavingAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "update-required" });
  });

  it("адрес — из COLLABORATION_URL: только origin ws: или wss:", async () => {
    stubFetch(200, ANSWER);
    vi.stubEnv("COLLABORATION_URL", "wss://collab.example.com");

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toMatchObject({
      data: { url: "wss://collab.example.com/collaboration" },
    });
  });

  it.each([
    ["http:", "http://localhost:3001"],
    ["с путём", "ws://localhost:3001/other"],
    ["с query", "ws://localhost:3001/?a=1"],
    ["не адрес", "localhost"],
  ])("COLLABORATION_URL %s — ошибка, запроса нет", async (_name, value) => {
    const fetchMock = stubFetch(200, ANSWER);

    vi.stubEnv("COLLABORATION_URL", value);

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "error", message: GENERIC });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("в production COLLABORATION_URL только wss:; ws: — ошибка, запроса нет", async () => {
    const fetchMock = stubFetch(200, ANSWER);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("COLLABORATION_URL", "ws://collab.example.com");

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "error", message: GENERIC });
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("COLLABORATION_URL", "wss://collab.example.com");

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toMatchObject({
      data: { url: "wss://collab.example.com/collaboration" },
    });
  });

  it("негодный COLLABORATION_URL пишется в лог сервера один раз, а не молча", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    stubFetch(200, ANSWER);
    vi.stubEnv("COLLABORATION_URL", "http://not-a-websocket.example.com");

    await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION);
    await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION);

    expect(consoleError).toHaveBeenCalledOnce();
    expect(String(consoleError.mock.calls[0]?.[0])).toContain(
      "COLLABORATION_URL",
    );
    consoleError.mockRestore();
  });

  it("ответ не по схеме — ошибка", async () => {
    stubFetch(200, { ...ANSWER, access: "admin" });

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "error", message: GENERIC });
  });

  it("ответ без id пользователя (backend старше frontend) — ошибка", async () => {
    stubFetch(200, { ...ANSWER, userId: undefined });

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "error", message: GENERIC });
  });

  it("404 — not-found", async () => {
    stubFetch(404, { message: "Document not found" });

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "not-found" });
  });

  it("другая ошибка backend — его сообщение", async () => {
    stubFetch(503, { message: "Service unavailable" });

    expect(
      await collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "error", message: "Service unavailable" });
  });

  it("401 — на /session-expired с документом в next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(
      collaborationTicketAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=%2Fdocuments%2F${DOCUMENT_ID}`,
    );
  });

  it.each([
    ["id не UUID", "../users", SCHEMA_VERSION],
    ["id не строка", 42, SCHEMA_VERSION],
    ["версия схемы пустая", DOCUMENT_ID, ""],
    ["версия схемы с пробелом", DOCUMENT_ID, "a b"],
    ["версия схемы не строка", DOCUMENT_ID, { toString: "x" }],
  ])("%s — ошибка, запроса нет", async (_name, id, version) => {
    const fetchMock = stubFetch(200, ANSWER);

    expect(await collaborationTicketAction(id, version)).toEqual({
      status: "error",
      message: GENERIC,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// Соединение, которое досылает правки после ухода со страницы (ADR-0010,
// sendAfterLeaving): redirect из server action увёл бы ту страницу, на
// которой пользователь уже находится, с ?next= на покинутый документ.
describe("collaborationTicketAfterLeavingAction", () => {
  it("ticket как у collaborationTicketAction", async () => {
    stubFetch(200, ANSWER);

    expect(
      await collaborationTicketAfterLeavingAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({
      status: "success",
      data: {
        ticket: TICKET,
        url: "ws://localhost:3001/collaboration",
        access: "editor",
        userId: USER_ID,
        generation: ANSWER.generation,
      },
    });
  });

  it("401 — unauthorized, без redirect", async () => {
    stubFetch(401, { message: "Authentication required" });

    expect(
      await collaborationTicketAfterLeavingAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "unauthorized" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("без cookie сессии — unauthorized, без запроса и без redirect", async () => {
    const fetchMock = stubFetch(200, ANSWER);

    cookieStore.get.mockReturnValue(undefined);

    expect(
      await collaborationTicketAfterLeavingAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "unauthorized" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("404 — not-found", async () => {
    stubFetch(404, { message: "Document not found" });

    expect(
      await collaborationTicketAfterLeavingAction(DOCUMENT_ID, SCHEMA_VERSION),
    ).toEqual({ status: "not-found" });
  });
});
