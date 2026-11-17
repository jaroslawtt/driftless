import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeRejectedSession,
  endSession,
  hasSessionCookie,
  refreshSessionExpiryMarker,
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

// The GET request the /session-expired route handler receives.
const getSessionExpiredRequest = (search = "", referer?: string): Request => {
  return new Request(`http://localhost:3000/session-expired${search}`, {
    ...(referer === undefined ? {} : { headers: { referer } }),
  });
};

// What the browser sends after a server action's redirect to
// /session-expired?next=…: Next's router has already put that URL into the
// address bar (so it is the Referer) and fetches /session-expired?_rsc=…
// without the query (ticket collaboration-debt/01).
const ROUTER_REQUEST_SEARCH = "?_rsc=2Md0sTUZcnjCijMr";
const getRouterReferer = (search: string): string => {
  return `http://localhost:3000/session-expired${search}`;
};

const DELETED_COOKIE = {
  name: "session",
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "lax",
};

// `session` and its expiry marker go together (ADR-0023, decision 5).
const expectBothCookiesDeleted = (): void => {
  expect(cookieStore.delete).toHaveBeenCalledTimes(2);
  expect(cookieStore.delete).toHaveBeenCalledWith(DELETED_COOKIE);
  expect(cookieStore.delete).toHaveBeenCalledWith({
    ...DELETED_COOKIE,
    name: "session-expires",
    httpOnly: false,
  });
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

    expect(cookieStore.set).toHaveBeenCalledWith({
      name: "session",
      value: TOKEN,
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(EXPIRES_AT),
    });
  });

  it("рядом ставит не-httpOnly session-expires: только время конца, без токена", async () => {
    await startSession({ token: TOKEN, expiresAt: EXPIRES_AT });

    expect(cookieStore.set).toHaveBeenCalledTimes(2);
    expect(cookieStore.set).toHaveBeenCalledWith({
      name: "session-expires",
      value: String(new Date(EXPIRES_AT).getTime()),
      httpOnly: false,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(EXPIRES_AT),
    });
    expect(JSON.stringify(cookieStore.set.mock.calls[1])).not.toContain(TOKEN);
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
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("на 401 уводит на /session-expired, где отвергнутая cookie удаляется", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      requestApiWithSession("/auth/me", { method: "GET" }),
    ).rejects.toThrow(/^NEXT_REDIRECT \/session-expired$/);
  });

  // Страница передаёт свой путь, чтобы вход вернул на неё (ADR-0008):
  // ссылка /share/<token> с протухшей cookie иначе потерялась бы.
  it("без cookie уводит на sign-in с next — путём страницы", async () => {
    await expect(
      requestApiWithSession("/auth/me", { method: "GET" }, "/share/abc"),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fshare%2Fabc$/);
  });

  it("на 401 передаёт next в /session-expired", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      requestApiWithSession("/auth/me", { method: "GET" }, "/share/abc"),
    ).rejects.toThrow(/^NEXT_REDIRECT \/session-expired\?next=%2Fshare%2Fabc$/);
  });

  it.each(["//evil.com", "/\\evil.com", "https://evil.com"])(
    "опасный next (%j) отбрасывает",
    async (next) => {
      useCookie(TOKEN);
      stubFetch(() =>
        Response.json({ message: "Authentication required" }, { status: 401 }),
      );

      await expect(
        requestApiWithSession("/auth/me", { method: "GET" }, next),
      ).rejects.toThrow(/^NEXT_REDIRECT \/session-expired$/);
    },
  );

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
      expectBothCookiesDeleted();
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

    await expect(
      closeRejectedSession(getSessionExpiredRequest()),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);

    const { url, init } = getRequest(fetchMock);

    expect(url).toMatch(/\/auth\/me$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
    expectBothCookiesDeleted();
  });

  it("действующую cookie не трогает: переход по чужой ссылке не выходит из аккаунта", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({
        user: { id: "1", email: "ada@example.com", fullName: "Ada" },
      }),
    );

    await expect(
      closeRejectedSession(getSessionExpiredRequest()),
    ).rejects.toThrow(/^NEXT_REDIRECT \/$/);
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

      await expect(
        closeRejectedSession(getSessionExpiredRequest()),
      ).rejects.toThrow(/^NEXT_REDIRECT \/$/);
      expect(cookieStore.delete).not.toHaveBeenCalled();
    },
  );

  it("отвергнутая cookie: на sign-in с тем же next", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      closeRejectedSession(getSessionExpiredRequest("?next=%2Fshare%2Fabc")),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fshare%2Fabc$/);
    expectBothCookiesDeleted();
  });

  // Ссылку на /session-expired может собрать кто угодно: next проверяется
  // здесь так же, как на страницах входа.
  it.each([
    "?next=%2F%2Fevil.com",
    "?next=%2F%5Cevil.com",
    "?next=https%3A%2F%2Fevil.com",
    "?next=%2F%09%2Fevil.com",
    "?next=javascript%3Aalert(1)",
  ])("опасный next (%s) отбрасывает", async (search) => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      closeRejectedSession(getSessionExpiredRequest(search)),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);
  });

  it("без cookie уводит на sign-in с next", async () => {
    await expect(
      closeRejectedSession(getSessionExpiredRequest("?next=%2Fshare%2Fabc")),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fshare%2Fabc$/);
  });

  // Сессия жива, а страница получила 401 — повторный заход по next снова
  // дал бы 401 и круг; главная покажет ошибку с повтором и выходом.
  it("действующая cookie: на главную, next не используется", async () => {
    useCookie(TOKEN);
    stubFetch(() =>
      Response.json({
        user: { id: "1", email: "ada@example.com", fullName: "Ada" },
      }),
    );

    await expect(
      closeRejectedSession(getSessionExpiredRequest("?next=%2Fshare%2Fabc")),
    ).rejects.toThrow(/^NEXT_REDIRECT \/$/);
  });

  it("без cookie сразу уводит на sign-in", async () => {
    const fetchMock = stubFetch(() => Response.json({}));

    await expect(
      closeRejectedSession(getSessionExpiredRequest()),
    ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Тикет collaboration-debt/01: после redirect из server action роутер Next
  // запрашивает /session-expired без query, а next остаётся только в Referer
  // — адресе /session-expired?next=…, который роутер уже поставил в строку.
  describe("next из Referer, когда роутер Next выбросил query", () => {
    it("отвергнутая cookie: удаляет и уводит на sign-in с next из Referer", async () => {
      useCookie(TOKEN);
      stubFetch(() =>
        Response.json({ message: "Authentication required" }, { status: 401 }),
      );

      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            ROUTER_REQUEST_SEARCH,
            getRouterReferer("?next=%2Fdocuments%2Fabc"),
          ),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fdocuments%2Fabc$/);
      expectBothCookiesDeleted();
    });

    it("без cookie: на sign-in с next из Referer", async () => {
      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            ROUTER_REQUEST_SEARCH,
            getRouterReferer("?next=%2Fdocuments%2Fabc"),
          ),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fdocuments%2Fabc$/);
    });

    // Referer — такой же ввод снаружи, как query: next из него проходит ту
    // же getSafeNextPath.
    it.each([
      "?next=%2F%2Fevil.com",
      "?next=%2F%5Cevil.com",
      "?next=https%3A%2F%2Fevil.com",
      "?next=%2F%09%2Fevil.com",
      "?next=javascript%3Aalert(1)",
    ])("опасный next в Referer (%s) отбрасывает", async (search) => {
      useCookie(TOKEN);
      stubFetch(() =>
        Response.json({ message: "Authentication required" }, { status: 401 }),
      );

      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            ROUTER_REQUEST_SEARCH,
            getRouterReferer(search),
          ),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);
    });

    // Страница, которая не передала next, по-прежнему ведёт на главную:
    // Referer, указывающий на неё саму, а не на /session-expired, — не next.
    it.each([
      "http://localhost:3000/documents/abc",
      "http://localhost:3000/documents/abc?next=%2Fshare%2Fabc",
      "http://localhost:3000/session-expired-not?next=%2Fshare%2Fabc",
      "not a url",
    ])("Referer %s next не даёт", async (referer) => {
      useCookie(TOKEN);
      stubFetch(() =>
        Response.json({ message: "Authentication required" }, { status: 401 }),
      );

      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(ROUTER_REQUEST_SEARCH, referer),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in$/);
    });

    // Origin Referer'а не сравнивается («Решения» тикета): чужой сайт даёт
    // только тот next, который мог бы положить в query сам, а результат —
    // всегда локальный путь.
    it.each([
      [
        "?next=%2Fdocuments%2Fabc",
        /^NEXT_REDIRECT \/sign-in\?next=%2Fdocuments%2Fabc$/,
      ],
      ["?next=%2F%2Fevil", /^NEXT_REDIRECT \/sign-in$/],
    ])("Referer с чужого origin (%s)", async (search, redirect) => {
      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            ROUTER_REQUEST_SEARCH,
            `https://evil.example/session-expired${search}`,
          ),
        ),
      ).rejects.toThrow(redirect);
    });

    it("next в query важнее Referer", async () => {
      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            "?next=%2Fshare%2Fabc",
            getRouterReferer("?next=%2Fdocuments%2Fabc"),
          ),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/sign-in\?next=%2Fshare%2Fabc$/);
    });

    it("действующая cookie: на главную и с next в Referer", async () => {
      useCookie(TOKEN);
      stubFetch(() =>
        Response.json({
          user: { id: "1", email: "ada@example.com", fullName: "Ada" },
        }),
      );

      await expect(
        closeRejectedSession(
          getSessionExpiredRequest(
            ROUTER_REQUEST_SEARCH,
            getRouterReferer("?next=%2Fdocuments%2Fabc"),
          ),
        ),
      ).rejects.toThrow(/^NEXT_REDIRECT \/$/);
      expect(cookieStore.delete).not.toHaveBeenCalled();
    });
  });
});

describe("refreshSessionExpiryMarker", () => {
  const meResponse = (body: unknown): Response => Response.json(body);
  const user = { id: "u1", email: "a@b.co", fullName: "Ada" };

  it("ставит session-expires из session.expiresAt ответа /auth/me", async () => {
    useCookie(TOKEN);
    const fetchMock = stubFetch(() =>
      meResponse({ user, session: { expiresAt: EXPIRES_AT } }),
    );

    const result = await refreshSessionExpiryMarker();

    expect(result).toEqual({
      status: "success",
      expiresAt: new Date(EXPIRES_AT).getTime(),
    });
    expect(getRequest(fetchMock).url).toMatch(/\/auth\/me$/);
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: "session-expires",
        httpOnly: false,
        value: String(new Date(EXPIRES_AT).getTime()),
      }),
    );
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("без cookie session — unauthorized, без запроса", async () => {
    const fetchMock = stubFetch(() => meResponse({}));

    expect(await refreshSessionExpiryMarker()).toEqual({
      status: "unauthorized",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("401 — unauthorized, cookie остаются", async () => {
    useCookie(TOKEN);
    stubFetch(() => new Response("{}", { status: 401 }));

    expect(await refreshSessionExpiryMarker()).toEqual({
      status: "unauthorized",
    });
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("backend без поля (выкладка не в том порядке) — unavailable", async () => {
    useCookie(TOKEN);
    stubFetch(() => meResponse({ user }));

    expect(await refreshSessionExpiryMarker()).toEqual({
      status: "unavailable",
    });
    expect(cookieStore.set).not.toHaveBeenCalled();
  });
});
