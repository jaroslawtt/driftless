import { headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userPasswordResetConfirmAction } from "./user-password-reset-confirm.action";
import { userPasswordResetRequestAction } from "./user-password-reset-request.action";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";
const SAME_ANSWER = "If an account exists for this address, we sent a link";

const stubFetch = (status: number, body?: unknown): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        body === undefined
          ? new Response(null, { status })
          : Response.json(body, { status }),
      ),
    ),
  );
};

const lastRequest = (): { init: RequestInit | undefined; url: string } => {
  const call = vi.mocked(fetch).mock.calls[0];

  return { init: call?.[1], url: String(call?.[0]) };
};

const setIncomingHeaders = (values: Record<string, string>): void => {
  vi.mocked(headers).mockResolvedValue(
    new Headers(values) as unknown as Awaited<ReturnType<typeof headers>>,
  );
};

beforeEach(() => {
  setIncomingHeaders({
    "user-agent": "Mozilla/5.0 Test",
    "x-forwarded-for": "198.51.100.4, 10.0.0.2",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("userPasswordResetRequestAction", () => {
  it("answers the same sentence and forwards the client address and user agent", async () => {
    stubFetch(202, { message: SAME_ANSWER });

    const result = await userPasswordResetRequestAction({
      email: "ada@example.com",
    });

    expect(result).toEqual({
      status: "success",
      data: { message: SAME_ANSWER },
    });

    const { init, url } = lastRequest();

    expect(url).toMatch(/\/auth\/password-reset\/request$/u);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ email: "ada@example.com" }));
    expect(init?.headers).toMatchObject({
      "X-Driftless-Client-Address": "198.51.100.4",
      "X-Driftless-User-Agent": "Mozilla/5.0 Test",
    });
  });

  it("leaves out the headers the request does not have", async () => {
    setIncomingHeaders({});
    stubFetch(202, { message: SAME_ANSWER });

    await userPasswordResetRequestAction({ email: "ada@example.com" });

    const sent = lastRequest().init?.headers as Record<string, string>;

    expect(Object.keys(sent)).toEqual(["content-type"]);
  });

  it("a 429 says to try later; anything else is the generic error", async () => {
    stubFetch(429, { message: "Too many attempts. Try again later." });

    expect(
      await userPasswordResetRequestAction({ email: "ada@example.com" }),
    ).toEqual({
      status: "error",
      message: "Too many attempts. Try again later.",
    });

    vi.unstubAllGlobals();
    stubFetch(500, { message: "boom" });

    expect(
      await userPasswordResetRequestAction({ email: "ada@example.com" }),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });

  it("refuses a payload off the schema without a request", async () => {
    stubFetch(202, { message: SAME_ANSWER });

    expect(
      (await userPasswordResetRequestAction({ email: "nope" })).status,
    ).toBe("error");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("userPasswordResetConfirmAction", () => {
  it("sends the token in the body only, never in the URL", async () => {
    stubFetch(204);

    const result = await userPasswordResetConfirmAction({
      password: "babbage42",
      token: TOKEN,
    });

    expect(result).toEqual({ status: "success" });

    const { init, url } = lastRequest();

    expect(url).toMatch(/\/auth\/password-reset\/confirm$/u);
    expect(url).not.toContain(TOKEN);
    expect(init?.body).toBe(
      JSON.stringify({ token: TOKEN, password: "babbage42" }),
    );
    expect(init?.headers).toMatchObject({
      "X-Driftless-Client-Address": "198.51.100.4",
    });
  });

  it("maps the backend's refusals to reasons", async () => {
    stubFetch(400, {
      code: "invalid-token",
      message: "This link is invalid or has expired. Request a new one.",
    });

    expect(
      await userPasswordResetConfirmAction({
        password: "babbage42",
        token: TOKEN,
      }),
    ).toEqual({
      status: "error",
      reason: "invalid-token",
      message: "This link is invalid or has expired. Request a new one.",
    });

    vi.unstubAllGlobals();
    stubFetch(429, { message: "Too many attempts. Try again later." });

    expect(
      await userPasswordResetConfirmAction({
        password: "babbage42",
        token: TOKEN,
      }),
    ).toMatchObject({ status: "error", reason: "rate-limited" });

    vi.unstubAllGlobals();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    expect(
      await userPasswordResetConfirmAction({
        password: "babbage42",
        token: TOKEN,
      }),
    ).toMatchObject({ status: "error", reason: "error" });
  });

  it("refuses a malformed token or a weak password without a request", async () => {
    stubFetch(204);

    expect(
      await userPasswordResetConfirmAction({
        password: "babbage42",
        token: "short",
      }),
    ).toMatchObject({ status: "error", reason: "invalid" });
    expect(
      await userPasswordResetConfirmAction({
        password: "nodigits",
        token: TOKEN,
      }),
    ).toMatchObject({ status: "error", reason: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
