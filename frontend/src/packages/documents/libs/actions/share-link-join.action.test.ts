import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareLinkJoinAction } from "./share-link-join.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SESSION_TOKEN = "raw-session-token";
// The shape generate() gives (43 base64url characters), deliberately plain.
const LINK_TOKEN = "share-link-token-".padEnd(43, "x");
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const IDLE = { status: "idle" } as const;

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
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
  vi.clearAllMocks();
});

describe("shareLinkJoinAction", () => {
  it("присоединяет на backend и уводит в документ", async () => {
    const fetchMock = stubFetch(200, {
      documentId: DOCUMENT_ID,
      access: "viewer",
    });

    await expect(shareLinkJoinAction(LINK_TOKEN, IDLE)).rejects.toThrow(
      /^NEXT_REDIRECT \/documents\/0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d$/,
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`http://localhost:3001/share-links/${LINK_TOKEN}/join`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${SESSION_TOKEN}`,
    });
  });

  it("404 — «unavailable»", async () => {
    stubFetch(404, { message: "Share link not found" });

    expect(await shareLinkJoinAction(LINK_TOKEN, IDLE)).toEqual({
      status: "unavailable",
    });
  });

  it("401 — на /session-expired со ссылкой в next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(shareLinkJoinAction(LINK_TOKEN, IDLE)).rejects.toThrow(
      new RegExp(
        `^NEXT_REDIRECT /session-expired\\?next=%2Fshare%2F${LINK_TOKEN}$`,
      ),
    );
  });

  it("другая ошибка бросается", async () => {
    stubFetch(500, { message: "Boom" });

    await expect(shareLinkJoinAction(LINK_TOKEN, IDLE)).rejects.toThrow("Boom");
  });

  // Привязанный аргумент приходит из браузера: форма токена проверяется до
  // запроса.
  it.each([
    ["короче 43 символов", LINK_TOKEN.slice(1)],
    ["длиннее 43 символов", `${LINK_TOKEN}x`],
    ["с чужими символами", `../${LINK_TOKEN.slice(3)}`],
    ["пустой", ""],
    ["не строка", 42],
    ["undefined", undefined],
  ])("токен %s — «unavailable» без запроса", async (_, token) => {
    const fetchMock = stubFetch(200, {});

    expect(await shareLinkJoinAction(token, IDLE)).toEqual({
      status: "unavailable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
