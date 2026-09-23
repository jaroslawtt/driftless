import { afterEach, describe, expect, it, vi } from "vitest";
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
    vi.fn(() => {
      return Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
      });
    }),
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("userSignUpAction", () => {
  it("возвращает клиенту { message, email } без токена сессии", async () => {
    stubFetch(200, BACKEND_RESPONSE);

    const result = await userSignUpAction(PAYLOAD);

    expect(result).toEqual({
      status: "success",
      data: {
        message: "Account created successfully",
        email: "ada@example.com",
      },
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("передаёт сообщение ошибки backend как есть", async () => {
    stubFetch(409, { message: "An account with this email already exists" });

    const result = await userSignUpAction(PAYLOAD);

    expect(result).toEqual({
      status: "error",
      message: "An account with this email already exists",
    });
  });
});
