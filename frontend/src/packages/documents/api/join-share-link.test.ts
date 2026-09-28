import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinShareLink } from "./join-share-link";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SESSION_TOKEN = "raw-session-token";
const LINK_TOKEN = "share-link-token";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const RETURN_PATH = `/share/${LINK_TOKEN}`;

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const useSessionCookie = (): void => {
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: SESSION_TOKEN } : undefined;
  });
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  useSessionCookie();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("joinShareLink", () => {
  it("POST /share-links/:token/join с токеном сессии, ответ по схеме", async () => {
    const fetchMock = stubFetch(200, {
      documentId: DOCUMENT_ID,
      access: "viewer",
    });

    expect(await joinShareLink(LINK_TOKEN, RETURN_PATH)).toEqual({
      documentId: DOCUMENT_ID,
      access: "viewer",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`http://localhost:3001/share-links/${LINK_TOKEN}/join`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${SESSION_TOKEN}`,
    });
  });

  it("404 — null", async () => {
    stubFetch(404, { message: "Share link not found" });

    expect(await joinShareLink(LINK_TOKEN, RETURN_PATH)).toBeNull();
  });

  it("токен кодируется и остаётся одним сегментом пути", async () => {
    const fetchMock = stubFetch(404, { message: "Share link not found" });

    await joinShareLink("../documents", RETURN_PATH);

    const [url] = fetchMock.mock.calls[0] as [string];

    expect(url).toBe("http://localhost:3001/share-links/..%2Fdocuments/join");
  });

  it("401 — на /session-expired с путём ссылки в next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(joinShareLink(LINK_TOKEN, RETURN_PATH)).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=%2Fshare%2F${LINK_TOKEN}`,
    );
  });

  it("без cookie — на вход с путём ссылки в next, backend не зовёт", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(200, {});

    await expect(joinShareLink(LINK_TOKEN, RETURN_PATH)).rejects.toThrow(
      `NEXT_REDIRECT /sign-in?next=%2Fshare%2F${LINK_TOKEN}`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("другая ошибка бросается с сообщением backend, без токена ссылки", async () => {
    stubFetch(500, { message: "Boom" });

    const error = await joinShareLink(LINK_TOKEN, RETURN_PATH).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Boom");
    expect((error as Error).message).not.toContain(LINK_TOKEN);
  });

  it("ответ не по схеме бросается общей ошибкой", async () => {
    stubFetch(200, { documentId: DOCUMENT_ID, access: "admin" });

    await expect(joinShareLink(LINK_TOKEN, RETURN_PATH)).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });
});
