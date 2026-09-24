import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeRejectedSession,
  endSession,
  hasSessionCookie,
  requestApiWithSession,
  startSession,
} from "./session.package";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  // The real redirect() throws to stop rendering; the stub throws too, so code
  // after a redirect never runs in the test either.
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "raw-session-token";
const EXPIRES_AT = "2026-10-23T10:00:00.000Z";

type CookieStoreStub = {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

let cookieStore: CookieStoreStub;

const useCookie = (value: string | undefined): void => {
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" && value !== undefined
      ? { name, value }
      : undefined;
  });
};

const stubFetch = (response: () => Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response()));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const getRequest = (
  fetchMock: ReturnType<typeof vi.fn>,
  index = 0,
): { url: string; init: RequestInit } => {
  const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];

  return { url, init };
};

const DELETED_COOKIE = {
  name: "session",
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax",
};

beforeEach(() => {
  cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  useCookie(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("startSession", () => {
  it("ставит httpOnly cookie session со сроком из ответа backend", async () => {
    await startSession({ token: TOKEN, expiresAt: EXPIRES_AT });

    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith({
      name: "session",
      value: TOKEN,
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(EXPIRES_AT),
    });
  });

  it("в development cookie без Secure: localhost ходит по http", async () => {
    vi.stubEnv("NODE_ENV", "development");

    await startSession({ token: TOKEN, expiresAt: EXPIRES_AT });

    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({ secure: false }),
    );
  });
});

describe("hasSessionCookie", () => {
  it("смотрит только на cookie session", () => {
    expect(hasSessionCookie(new Map([["session", "x"]]))).toBe(true);
    expect(hasSessionCookie(new Map([["other", "x"]]))).toBe(false);
  });
});

describe("requestApiWithSession", () => {
  it("подставляет токен из cookie в Authorization: Bearer", async () => {
    useCookie(TOKEN);
    const fetchMock = stubFetch(() => Response.json({ ok: true }));

    const result = await requestApiWithSession("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "success",
      statusCode: 200,
      data: { ok: true },
    });
    expect(
      new Headers(getRequest(fetchMock).init.headers).get("authorization"),
    ).toBe(`Bearer ${TOKEN}`);
  });

  it("без cookie не ходит в backend и уводит на sign-in", async () => {
    const fetchMock = stubFetch(() => Response.json({}));

    await expect(
      requestApiWithSession("/auth/me", { method: "GET" }),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("на 401 уводит на /session-expired, где отвергнутая cookie удаляется", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      requestApiWithSession("/auth/me", { method: "GET" }),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
  });

  it("другие ошибки отдаёт вызывающему как есть", async () => {
    useCookie(TOKEN);
    stubFetch(() => Response.json({ message: "Boom" }, { status: 500 }));

    const result = await requestApiWithSession("/auth/me", { method: "GET" });

    expect(result).toEqual({
      status: "error",
      statusCode: 500,
      message: "Boom",
    });
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("endSession", () => {
  it.each([
    ["204", (): Response => new Response(null, { status: 204 })],
    [
      "401 (сессию уже отозвали)",
      (): Response => Response.json({ message: "x" }, { status: 401 }),
    ],
    ["500", (): Response => new Response("", { status: 500 })],
  ])(
    "отзывает сессию в backend и удаляет cookie при ответе %s",
    async (_case, response) => {
      useCookie(TOKEN);
      const fetchMock = stubFetch(response);

      await endSession();

      const { url, init } = getRequest(fetchMock);

      expect(url).toMatch(/\/auth\/sign-out$/);
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("authorization")).toBe(
        `Bearer ${TOKEN}`,
      );
      expect(cookieStore.delete).toHaveBeenCalledExactlyOnceWith(
        DELETED_COOKIE,
      );
    },
  );

  it("без cookie не ходит в backend", async () => {
    const fetchMock = stubFetch(() => new Response(null, { status: 204 }));

    await endSession();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("closeRejectedSession", () => {
  it("cookie, которую backend отверг (401), удаляет и уводит на sign-in", async () => {
    useCookie(TOKEN);
    const fetchMock = stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(closeRejectedSession()).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );

    const { url, init } = getRequest(fetchMock);

    expect(url).toMatch(/\/auth\/me$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(cookieStore.delete).toHaveBeenCalledExactlyOnceWith(DELETED_COOKIE);
  });

  it("действующую cookie не трогает: переход по чужой ссылке не выходит из аккаунта", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({
        user: { id: "1", email: "ada@example.com", fullName: "Ada" },
      }),
    );

    await expect(closeRejectedSession()).rejects.toThrow(/^NEXT_REDIRECT \/$/);
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  // Отказ подтверждает только 401. Сбой backend ничего не говорит о сессии:
  // cookie остаётся, пользователь уходит на главную, где ошибку покажет
  // error.tsx с повтором и выходом.
  it.each([
    [
      "500",
      (): Promise<Response> =>
        Promise.resolve(Response.json({ message: "Boom" }, { status: 500 })),
    ],
    [
      "сетевой сбой",
      (): Promise<Response> => Promise.reject(new TypeError("fetch failed")),
    ],
  ])(
    "при ответе %s cookie не удаляет и уводит на главную",
    async (_case, response) => {
      useCookie(TOKEN);
      vi.stubGlobal("fetch", vi.fn(response));

      await expect(closeRejectedSession()).rejects.toThrow(
        /^NEXT_REDIRECT \/$/,
      );
      expect(cookieStore.delete).not.toHaveBeenCalled();
    },
  );

  it("без cookie сразу уводит на sign-in", async () => {
    const fetchMock = stubFetch(() => Response.json({}));

    await expect(closeRejectedSession()).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
