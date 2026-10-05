import { DocumentValidationRule } from "@shared/index";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentCreateAction } from "./document-create.action";
import { documentUpdateAction } from "./document-update.action";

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

// Что backend отвечает на создание и сохранение (DocumentResponseDto).
const BACKEND_DOCUMENT = {
  id: ID,
  title: "Q4 planning",
  content: CONTENT,
  version: 2,
  createdAt: "2026-09-24T10:00:00.000Z",
  updatedAt: "2026-09-25T09:30:00.000Z",
  access: "owner",
};

const SAVE_RESPONSE = {
  id: ID,
  version: 2,
  createdAt: "2026-09-24T10:00:00.000Z",
  updatedAt: "2026-09-25T09:30:00.000Z",
};

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const getRequest = (
  fetchMock: ReturnType<typeof vi.fn>,
): { url: string; init: RequestInit } => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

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

    const result = await documentCreateAction({
      title: "Untitled",
      content: CONTENT,
    });

    expect(result).toEqual({
      status: "success",
      data: { ...SAVE_RESPONSE, version: 1 },
    });

    const { url, init } = getRequest(fetchMock);

    expect(url).toBe("http://localhost:3001/documents");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
    expect(JSON.parse(init.body as string)).toEqual({
      title: "Untitled",
      content: CONTENT,
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("содержимое не по схеме — invalid без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);

    const result = await documentCreateAction({
      title: "Untitled",
      content: {
        type: "doc",
        content: [{ type: "codeBlock", attrs: { language: "cobol" } }],
      },
    });

    expect(result).toEqual({ status: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("содержимое больше предела backend — too-large без запроса", async () => {
    const fetchMock = stubFetch(201, BACKEND_DOCUMENT);
    const text = "x".repeat(DocumentValidationRule.CONTENT_MAX_BYTES);

    const result = await documentCreateAction({
      title: "Untitled",
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      },
    });

    expect(result).toEqual({ status: "too-large" });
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

    expect(
      await documentCreateAction({ title: "Untitled", content: CONTENT }),
    ).toEqual(expected);
  });

  it("ответ другой формы — общая ошибка", async () => {
    stubFetch(201, { id: ID });

    expect(
      await documentCreateAction({ title: "Untitled", content: CONTENT }),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });

  it("401 уводит на /session-expired", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(
      documentCreateAction({ title: "Untitled", content: CONTENT }),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
  });
});

describe("documentUpdateAction", () => {
  it("PATCH /documents/:id с версией; клиенту — новая версия", async () => {
    const fetchMock = stubFetch(200, BACKEND_DOCUMENT);

    const result = await documentUpdateAction(ID, {
      title: "Untitled",
      content: CONTENT,
      version: 1,
    });

    expect(result).toEqual({ status: "success", data: SAVE_RESPONSE });

    const { url, init } = getRequest(fetchMock);

    expect(url).toBe(`http://localhost:3001/documents/${ID}`);
    expect(init.method).toBe("PATCH");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
    expect(JSON.parse(init.body as string)).toEqual({
      title: "Untitled",
      content: CONTENT,
      version: 1,
    });
  });

  it("409 — отдельный результат conflict", async () => {
    stubFetch(409, {
      message: "The document was changed elsewhere",
      version: 3,
    });

    expect(
      await documentUpdateAction(ID, {
        title: "Untitled",
        content: CONTENT,
        version: 1,
      }),
    ).toEqual({ status: "conflict" });
  });

  it.each([
    // Права на правку больше нет (ADR-0008): 403 — владелец сделал
    // viewer'ом, 404 — удалил из участников или удалил документ.
    [403, { status: "forbidden" }],
    [404, { status: "forbidden" }],
    [413, { status: "too-large" }],
    [422, { status: "invalid" }],
  ])("ответ %i — %o, а не общая ошибка", async (statusCode, expected) => {
    stubFetch(statusCode, { message: "Invalid document payload" });

    expect(
      await documentUpdateAction(ID, {
        title: "Untitled",
        content: CONTENT,
        version: 1,
      }),
    ).toEqual(expected);
  });

  it("5xx и недоступный backend — ошибка", async () => {
    stubFetch(503, { message: "Service unavailable" });

    expect(
      await documentUpdateAction(ID, {
        title: "Untitled",
        content: CONTENT,
        version: 1,
      }),
    ).toEqual({ status: "error", message: "Service unavailable" });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    expect(
      await documentUpdateAction(ID, {
        title: "Untitled",
        content: CONTENT,
        version: 1,
      }),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });

  // id приходит из браузера: путь к другому маршруту backend из него не
  // собрать.
  it.each(["../auth/sign-out", "weekly-plan", ""])(
    "id не UUID (%s) — ошибка без запроса",
    async (id) => {
      const fetchMock = stubFetch(200, BACKEND_DOCUMENT);

      expect(
        await documentUpdateAction(id, {
          title: "Untitled",
          content: CONTENT,
          version: 1,
        }),
      ).toEqual({
        status: "error",
        message: "Something went wrong. Please try again.",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
