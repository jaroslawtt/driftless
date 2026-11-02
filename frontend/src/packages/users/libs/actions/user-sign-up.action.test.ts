import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userSignUpAction } from "./user-sign-up.action";

const TOKEN = "raw-session-token-that-must-stay-on-the-next-server";

const PAYLOAD = {
  fullName: "Ada Lovelace",
  email: "ada@example.com",
  password: "lovelace1",
  hasAcceptedTerms: true,
};

// What the backend answers to a successful sign-up (AuthSessionResponseDto).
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

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("userSignUpAction", () => {
  it("возвращает клиенту { message, userId, email } без токена сессии", async () => {
    stubFetch(200, BACKEND_RESPONSE);

    const result = await userSignUpAction(PAYLOAD);

    expect(result).toEqual({
      status: "success",
      data: {
        message: "Account created successfully",
        userId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
        email: "ada@example.com",
      },
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("кладёт токен в httpOnly cookie session со сроком сессии", async () => {
    stubFetch(200, BACKEND_RESPONSE);

    await userSignUpAction(PAYLOAD);

    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith({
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

      const result = await userSignUpAction(PAYLOAD);

      expect(result).toEqual({
        status: "error",
        message: "Something went wrong. Please try again.",
      });
      expect(JSON.stringify(result)).not.toContain(TOKEN);
      expect(cookieStore.set).not.toHaveBeenCalled();
    },
  );

  it("передаёт сообщение ошибки backend как есть", async () => {
    stubFetch(409, { message: "An account with this email already exists" });

    const result = await userSignUpAction(PAYLOAD);

    expect(result).toEqual({
      status: "error",
      message: "An account with this email already exists",
    });
    expect(cookieStore.set).not.toHaveBeenCalled();
  });
});
