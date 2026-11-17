import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userSignInAction } from "./user-sign-in.action";

const TOKEN = "raw-session-token-that-must-stay-on-the-next-server";

const PAYLOAD = {
  email: "ada@example.com",
  password: "lovelace1",
};

// What the backend answers to a successful sign-in (AuthSessionResponseDto).
const BACKEND_RESPONSE = {
  user: {
    id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
    email: "ada@example.com",
    fullName: "Ada Lovelace",
  },
  session: { token: TOKEN, expiresAt: "2026-10-23T10:00:00.000Z" },
};

const stubFetch = (status: number, body: unknown): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json(body, { status }))),
  );
};

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      "user-agent": "Mozilla/5.0 Test",
      "x-forwarded-for": "203.0.113.7, 10.0.0.1",
    }) as unknown as Awaited<ReturnType<typeof headers>>,
  );
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("userSignInAction", () => {
  it("возвращает клиенту { message, userId, email } без токена сессии", async () => {
    stubFetch(200, BACKEND_RESPONSE);

    const result = await userSignInAction(PAYLOAD);

    expect(result).toEqual({
      status: "success",
      data: {
        message: "Signed in successfully",
        userId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
        email: "ada@example.com",
      },
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("кладёт токен в httpOnly cookie session со сроком сессии", async () => {
    stubFetch(200, BACKEND_RESPONSE);

    await userSignInAction(PAYLOAD);

    expect(cookieStore.set).toHaveBeenCalledWith({
      name: "session",
      value: TOKEN,
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date("2026-10-23T10:00:00.000Z"),
    });
  });

  it.each([
    ["без user", { session: BACKEND_RESPONSE.session }],
    ["без session", { user: BACKEND_RESPONSE.user, token: TOKEN }],
    ["старый ответ { message, email }", { message: "ok", token: TOKEN }],
    [
      "expiresAt не дата",
      { ...BACKEND_RESPONSE, session: { token: TOKEN, expiresAt: "soon" } },
    ],
    ["не объект", TOKEN],
  ])(
    "ответ backend другой формы (%s) — общая ошибка без токена",
    async (_case, body) => {
      stubFetch(200, body);

      const result = await userSignInAction(PAYLOAD);

      expect(result).toEqual({
        status: "error",
        message: "Something went wrong. Please try again.",
      });
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(cookieStore.set).not.toHaveBeenCalled();
    },
  );

  it("передаёт сообщение 401 backend как есть", async () => {
    stubFetch(401, { message: "Invalid email or password" });

    const result = await userSignInAction(PAYLOAD);

    expect(result).toEqual({
      status: "error",
      message: "Invalid email or password",
    });
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("forwards the client address and the user agent in the backend's own headers", async () => {
    stubFetch(401, { message: "Invalid email or password" });

    await userSignInAction(PAYLOAD);

    const init = vi.mocked(fetch).mock.calls[0]?.[1];

    expect(init?.headers).toMatchObject({
      "X-Driftless-Client-Address": "203.0.113.7",
      "X-Driftless-User-Agent": "Mozilla/5.0 Test",
    });
  });
});
