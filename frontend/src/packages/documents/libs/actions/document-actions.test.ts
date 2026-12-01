import { DocumentValidationRule } from "@shared/index";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentCreateAction } from "./document-create.action";
import { documentsArchiveAction } from "./documents-archive.action";
import { documentsPurgeAction } from "./documents-purge.action";
import { documentsRestoreAction } from "./documents-restore.action";
import { documentsTrashAction } from "./documents-trash.action";
import { documentsUnarchiveAction } from "./documents-unarchive.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "raw-session-token-that-must-stay-on-the-next-server";
const ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Q4 planning" }],
    },
    { type: "paragraph" },
  ],
};

// Base64 состояния Y.Doc, которое шлёт первая правка нового документа.
const STATE = "AQLmyx0AAQ==";

// Что backend отвечает на создание (DocumentResponseDto).
const BACKEND_DOCUMENT = {
  id: ID,
  title: "Q4 planning",
  content: CONTENT,
  version: 2,
  createdAt: "2026-09-24T10:00:00.000Z",
  updatedAt: "2026-09-25T09:30:00.000Z",
  archivedAt: null,
  trashedAt: null,
  access: "owner",
};

const SAVE_RESPONSE = {
  id: ID,
  version: 2,
  createdAt: "2026-09-24T10:00:00.000Z",
  updatedAt: "2026-09-25T09:30:00.000Z",
};

// Пользователь сессии: GET /auth/me, которым создание проверяет, что cookie
// всё ещё того, чья страница (offline-resilience/02).
const USER_ID = "5f0c2e4a-1b3d-4c5e-8f6a-7b8c9d0e1f2a";
const ME_PATH = "/auth/me";

const stubFetch = (
  status: number,
  body: unknown,
  sessionUserId = USER_ID,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve(
      url.endsWith(ME_PATH)
        ? Response.json({
            user: {
              id: sessionUserId,
              email: "ada@example.com",
              fullName: "Ada Lovelace",
            },
          })
        : Response.json(body, { status }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

// Первый запрос, кроме проверки пользователя.
const getRequest = (
  fetchMock: ReturnType<typeof vi.fn>,
): { url: string; init: RequestInit } => {
  const [url, init] = (fetchMock.mock.calls as [string, RequestInit][]).find(
    ([called]) => !called.endsWith(ME_PATH),
  ) ?? ["", {}];

  return { url, init };
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("documentCreateAction", () => {
  it("POST /documents с токеном сессии; клиенту — id, версия и даты", async () => {
    const fetchMock = stubFetch(201, { ...BACKEND_DOCUMENT, version: 1 });

    const result = await documentCreateAction({ state: STATE }, USER_ID);

    expect(result).toEqual({
      status: "success",
      data: { ...SAVE_RESPONSE, version: 1 },
      created: true,
    });

    const { url, init } = getRequest(fetchMock);

    expect(url).toBe("http://localhost:3001/documents");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
    expect(JSON.parse(init.body as string)).toEqual({ state: STATE });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  // collaboration-debt/02: повтор с тем же ключом черновика backend
  // отвечает 200 с уже созданным документом — для клиента это тот же успех.
  // 201 — этот запрос создал документ, 200 — ключ уже был у документа:
  // редактор решает по `created`, чей это ключ (ревью PR #50).
  it("ключ черновика уходит в теле; повтор (200) — успех с created: false", async () => {
    const draftId = "0b5c3f7e-8d1a-4c2b-9e6f-1a2b3c4d5e6f";
    const fetchMock = stubFetch(200, { ...BACKEND_DOCUMENT, version: 1 });

    const result = await documentCreateAction(
      { state: STATE, draftId },
      USER_ID,
    );

    expect(result).toEqual({
      status: "success",
      data: { ...SAVE_RESPONSE, version: 1 },
      created: false,
    });
    expect(JSON.parse(getRequest(fetchMock).init.body as string)).toEqual({
      state: STATE,
      draftId,
    });
  });

  // Новый документ из пространства или папки (ADR-0020): место уходит в
  // теле POST /documents, backend кладёт документ туда при создании.
  it("место нового документа уходит в теле: spaceId и folderId", async () => {
    const draftId = "0b5c3f7e-8d1a-4c2b-9e6f-1a2b3c4d5e6f";
    const spaceId = "11111111-1111-4111-8111-111111111111";
    const folderId = "21111111-1111-4111-8111-111111111111";
    const fetchMock = stubFetch(201, { ...BACKEND_DOCUMENT, version: 1 });

    const result = await documentCreateAction(
      { state: STATE, draftId, spaceId, folderId },
      USER_ID,
    );

    expect(result).toMatchObject({ status: "success", created: true });
    expect(result).not.toHaveProperty("placeRefused");
    expect(JSON.parse(getRequest(fetchMock).init.body as string)).toEqual({
      state: STATE,
      draftId,
      spaceId,
      folderId,
    });
  });

  it("папка без пространства — invalid без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    expect(
      await documentCreateAction(
        { state: STATE, folderId: "21111111-1111-4111-8111-111111111111" },
        USER_ID,
      ),
    ).toEqual({ status: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Пространство или папку удалили, пока черновик был открыт, или
  // пространство полно: отказ backend ничего не создал, и текст не должен
  // застрять в черновике — тот же черновик создаётся вне пространств.
  it.each([
    [404, { message: "Folder not found" }, "place-unavailable"],
    [409, { code: "document-limit", message: "Space is full" }, "space-full"],
  ])(
    "место отказано (%i) — второй POST того же черновика без места, с причиной для уведомления",
    async (statusCode, refusal, placeRefused) => {
      const draftId = "0b5c3f7e-8d1a-4c2b-9e6f-1a2b3c4d5e6f";
      const spaceId = "11111111-1111-4111-8111-111111111111";
      const bodies: unknown[] = [];
      const fetchMock = vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith(ME_PATH)) {
          return Promise.resolve(
            Response.json({
              user: {
                id: USER_ID,
                email: "ada@example.com",
                fullName: "Ada Lovelace",
              },
            }),
          );
        }

        bodies.push(JSON.parse(String(init?.body)));

        return Promise.resolve(
          bodies.length === 1
            ? Response.json(refusal, { status: statusCode })
            : Response.json(
                { ...BACKEND_DOCUMENT, version: 1 },
                { status: 201 },
              ),
        );
      });

      vi.stubGlobal("fetch", fetchMock);

      const result = await documentCreateAction(
        { state: STATE, draftId, spaceId, folderId: null },
        USER_ID,
      );

      expect(result).toMatchObject({
        status: "success",
        created: true,
        placeRefused,
      });
      expect(bodies).toEqual([
        { state: STATE, draftId, spaceId, folderId: null },
        { state: STATE, draftId },
      ]);
    },
  );

  it("ключ черновика не UUID — invalid без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    const result = await documentCreateAction(
      { state: STATE, draftId: "draft-1" },
      USER_ID,
    );

    expect(result).toEqual({ status: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("state не base64 — invalid без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    const result = await documentCreateAction(
      { state: "not base64!" },
      USER_ID,
    );

    expect(result).toEqual({ status: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("state длиннее предела backend — too-large без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    const result = await documentCreateAction(
      { state: "A".repeat(DocumentValidationRule.STATE_MAX_LENGTH + 4) },
      USER_ID,
    );

    expect(result).toEqual({ status: "too-large" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Server action вызывают с любым аргументом: старое тело из title и
  // content схема не пропускает.
  it("тело без state — invalid без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    const result = await documentCreateAction(
      // Нарочно не по типу: так action вызвал бы старый клиент.
      { title: "Untitled", content: CONTENT } as unknown as { state: string },
      USER_ID,
    );

    expect(result).toEqual({ status: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [413, { status: "too-large" }],
    [422, { status: "invalid" }],
    [500, { status: "error", message: "Internal server error" }],
    // У создания нет документа, доступ к которому можно потерять: 403 и 404
    // — обычная ошибка с Retry, не forbidden.
    [403, { status: "error", message: "Internal server error" }],
    [404, { status: "error", message: "Internal server error" }],
  ])("ответ %i — %o", async (statusCode, expected) => {
    stubFetch(statusCode, { message: "Internal server error" });

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual(
      expected,
    );
  });

  // Проверка пользователя не прошла, POST не уходил: не «error», после
  // которого страница считает, что документ мог быть создан (ревью PR #79).
  it("backend недоступен (fetch отклонён) — not-sent, POST не уходит", async () => {
    const fetchMock = vi.fn(() =>
      Promise.reject(new TypeError("fetch failed")),
    );

    vi.stubGlobal("fetch", fetchMock);

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual({
      status: "not-sent",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("GET /auth/me ответил 500 — not-sent, POST не уходит", async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith(ME_PATH)
          ? Response.json({ message: "boom" }, { status: 500 })
          : Response.json(BACKEND_DOCUMENT, { status: 201 }),
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual({
      status: "not-sent",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // Server action зовут с любым аргументом, в том числе без объекта.
  it.each([null, undefined])(
    "аргумент %s — invalid без запроса",
    async (payload) => {
      const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

      expect(
        await documentCreateAction(
          payload as unknown as { state: string },
          USER_ID,
        ),
      ).toEqual({ status: "invalid" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("ответ другой формы — общая ошибка", async () => {
    stubFetch(201, { id: ID });

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });

  it("401 уводит на /session-expired", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(
      documentCreateAction({ state: STATE }, USER_ID),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
  });

  // Вопрос тикета offline-resilience/02: cookie браузера могло стать чужим,
  // пока страница черновика открыта. Создание сперва спрашивает GET
  // /auth/me тем же токеном, что пойдёт в POST, и не создаёт документ
  // другому пользователю.
  it("cookie другого пользователя — session-changed, POST не уходит", async () => {
    const fetchMock = stubFetch(
      201,
      BACKEND_DOCUMENT,
      "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b",
    );

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual({
      status: "session-changed",
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`http://localhost:3001${ME_PATH}`);
    expect(init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
  });

  it("пользователь сессии тот же — проверка, затем POST тем же токеном", async () => {
    const fetchMock = stubFetch(201, { ...BACKEND_DOCUMENT, version: 1 });

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toMatchObject(
      { status: "success" },
    );

    const urls = (fetchMock.mock.calls as [string, RequestInit][]).map(
      ([url, init]) => [url, init.method],
    );

    expect(urls).toEqual([
      [`http://localhost:3001${ME_PATH}`, "GET"],
      ["http://localhost:3001/documents", "POST"],
    ]);
  });

  it("GET /auth/me не ответил по схеме — not-sent, POST не уходит", async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith(ME_PATH)
          ? Response.json({ user: { id: 1 } })
          : Response.json(BACKEND_DOCUMENT, { status: 201 }),
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    expect(await documentCreateAction({ state: STATE }, USER_ID)).toEqual({
      status: "not-sent",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([undefined, "", 42])(
    "ожидаемый пользователь %s — invalid без запроса",
    async (expected) => {
      const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

      expect(
        await documentCreateAction(
          { state: STATE },
          expected as unknown as string,
        ),
      ).toEqual({ status: "invalid" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

// Корзина отвечает 200 { unpublishedIds } (ADR-0029, решение 9).
describe("documentsTrashAction: снятые публикации", () => {
  const OTHER_ID = "7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b4a";

  it("200 с телом — success с unpublishedIds", async () => {
    stubFetch(200, { unpublishedIds: [OTHER_ID] });

    expect(await documentsTrashAction([ID, OTHER_ID])).toEqual({
      status: "success",
      unpublishedIds: [OTHER_ID],
    });
  });

  it("нечитаемое тело 200 — всё равно success, снятых нет", async () => {
    stubFetch(200, { unpublishedIds: "nope" });

    expect(await documentsTrashAction([ID])).toEqual({
      status: "success",
      unpublishedIds: [],
    });
  });
});

// Архив и корзина (ADR-0011, решение 5): один маршрут на действие, тело
// { ids }, ответ 204.
describe.each([
  ["documentsArchiveAction", documentsArchiveAction, "/archive"],
  ["documentsUnarchiveAction", documentsUnarchiveAction, "/unarchive"],
  ["documentsTrashAction", documentsTrashAction, "/trash"],
  ["documentsRestoreAction", documentsRestoreAction, "/restore"],
  ["documentsPurgeAction", documentsPurgeAction, "/purge"],
])("%s", (_name, action, path) => {
  const OTHER_ID = "7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b4a";
  const stubNoContent = (): ReturnType<typeof vi.fn> => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );

    vi.stubGlobal("fetch", fetchMock);

    return fetchMock;
  };

  it(`POST /documents${path} с { ids } и токеном сессии; 204 — success`, async () => {
    const fetchMock = stubNoContent();

    expect(await action([ID, OTHER_ID], `/documents/${ID}`)).toEqual(
      // Trash names the publications it took away; a 204 names none.
      path === "/trash"
        ? { status: "success", unpublishedIds: [] }
        : { status: "success" },
    );
    expect(fetchMock).toHaveBeenCalledOnce();

    const { url, init } = getRequest(fetchMock);

    expect(url).toBe(`http://localhost:3001/documents${path}`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ ids: [ID, OTHER_ID] });
    expect(new Headers(init.headers).get("Authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it.each([
    ["не UUID", ["not-a-uuid"]],
    ["пустой список", []],
    ["повтор id", [ID, ID]],
    [
      "больше предела",
      Array.from(
        { length: DocumentValidationRule.BULK_IDS_MAX + 1 },
        (_, index) =>
          `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      ),
    ],
    ["не массив", "oops"],
  ])("%s — invalid без запроса", async (_case, ids) => {
    const fetchMock = stubNoContent();

    expect(await action(ids as string[])).toEqual({
      status: "error",
      reason: "invalid",
      message: "Something went wrong. Please try again.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("401 уводит на /session-expired с путём страницы", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(action([ID], `/documents/${ID}`)).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=${encodeURIComponent(`/documents/${ID}`)}`,
    );
  });

  it("401 с чужим адресом в next — /session-expired без next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(action([ID], "//evil.example")).rejects.toThrow(
      /^NEXT_REDIRECT \/session-expired$/,
    );
  });

  it.each([
    [409, "conflict", "Document is in Trash"],
    [404, "not-found", "Document not found"],
    [
      403,
      "forbidden",
      "You do not have permission to do this with the document",
    ],
    [422, "invalid", "Invalid document ids"],
    [413, "invalid", "Payload too large"],
    [500, "error", "Internal server error"],
  ])(
    "ответ %i — отказ %s с сообщением backend",
    async (code, reason, message) => {
      stubFetch(code, { message });

      expect(await action([ID])).toEqual({ status: "error", reason, message });
    },
  );

  it("backend недоступен — error с общим сообщением", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    expect(await action([ID])).toEqual({
      status: "error",
      reason: "error",
      message: "Something went wrong. Please try again.",
    });
  });
});
