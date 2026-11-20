import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGoogleCallbackResponse } from "./get-google-callback-response";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const VERIFIER = "a".repeat(43);
const LINK_TOKEN = "L".repeat(43);
const FLOW = {
  state: "state-value",
  nonce: "nonce-value",
  codeVerifier: VERIFIER,
  next: "/documents/1",
  intent: "sign-in",
};
const SESSION_BODY = {
  user: { id: "user-1", email: "ada@example.com", fullName: "Ada" },
  session: { token: "raw-token", expiresAt: "2026-12-01T10:00:00.000Z" },
};

const setCookies = (values: Record<string, string>): void => {
  cookieStore.get.mockImplementation((name: string) => {
    const value = values[name];

    return value === undefined ? undefined : { name, value };
  });
};

const withFlow = (flow: unknown = FLOW): void => {
  setCookies({ "google-oauth": JSON.stringify(flow) });
};

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const callback = (query: string): Promise<Response> => {
  return getGoogleCallbackResponse(
    new Request(`http://127.0.0.1:3100/api/auth/google/callback${query}`),
  );
};

const expectFlowCookieDeleted = (): void => {
  expect(cookieStore.delete).toHaveBeenCalledWith(
    expect.objectContaining({ name: "google-oauth", path: "/api/auth/google" }),
  );
};

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      "user-agent": "Mozilla/5.0 Test",
      "x-forwarded-for": "203.0.113.7",
    }) as unknown as Awaited<ReturnType<typeof headers>>,
  );
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  setCookies({});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/auth/google/callback", () => {
  it("signs in: the session cookie, then /auth/complete with next", async () => {
    withFlow();
    const fetchMock = stubFetch(200, SESSION_BODY);

    const response = await callback("?code=the-code&state=state-value");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/auth/complete?next=%2Fdocuments%2F1",
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "session",
        value: "raw-token",
        httpOnly: true,
      }),
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: "session-expires", httpOnly: false }),
    );
    expectFlowCookieDeleted();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("/auth/google"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          code: "the-code",
          codeVerifier: VERIFIER,
          nonce: "nonce-value",
        }),
        headers: expect.objectContaining({
          "X-Driftless-Client-Address": "203.0.113.7",
          "X-Driftless-User-Agent": "Mozilla/5.0 Test",
        }),
      }),
    );
  });

  it("a created account (201) signs in the same way", async () => {
    withFlow({ ...FLOW, next: null });
    stubFetch(201, SESSION_BODY);

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toBe("/auth/complete");
  });

  it("with no flow cookie answers google-failed and calls nothing", async () => {
    const fetchMock = stubFetch(200, SESSION_BODY);

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toBe(
      "/sign-in?status=google-failed",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
    expectFlowCookieDeleted();
  });

  it("a broken flow cookie counts as missing", async () => {
    setCookies({ "google-oauth": "{not json" });
    const fetchMock = stubFetch(200, SESSION_BODY);

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toBe(
      "/sign-in?status=google-failed",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a different state", "?code=c&state=other"],
    ["a missing state", "?code=c"],
    ["an empty state", "?code=c&state="],
    ["a repeated state", "?code=c&state=state-value&state=state-value"],
    ["a longer state", "?code=c&state=state-value-and-more"],
  ])("%s: google-failed, no session, no backend call", async (_name, query) => {
    withFlow();
    const fetchMock = stubFetch(200, SESSION_BODY);

    const response = await callback(query);

    expect(response.headers.get("location")).toBe(
      "/sign-in?next=%2Fdocuments%2F1&status=google-failed",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
    expectFlowCookieDeleted();
  });

  it("access_denied is google-cancelled, any other error google-failed", async () => {
    withFlow();
    const fetchMock = stubFetch(200, SESSION_BODY);

    const cancelled = await callback("?error=access_denied&state=state-value");
    const failed = await callback("?error=server_error&state=state-value");

    expect(cancelled.headers.get("location")).toBe(
      "/sign-in?next=%2Fdocuments%2F1&status=google-cancelled",
    );
    expect(failed.headers.get("location")).toBe(
      "/sign-in?next=%2Fdocuments%2F1&status=google-failed",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a missing or repeated code is google-failed", async () => {
    withFlow();
    const fetchMock = stubFetch(200, SESSION_BODY);

    const missing = await callback("?state=state-value");
    const repeated = await callback("?state=state-value&code=a&code=b");

    for (const response of [missing, repeated]) {
      expect(response.headers.get("location")).toContain("google-failed");
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("409 link-required keeps the token in the google-link cookie and opens the link screen", async () => {
    withFlow();
    stubFetch(409, {
      code: "link-required",
      message: "An account with this address exists",
      linkToken: LINK_TOKEN,
      email: "ada@example.com",
    });

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toBe(
      "/sign-in/link-google?next=%2Fdocuments%2F1",
    );
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith({
      name: "google-link",
      value: JSON.stringify({
        linkToken: LINK_TOKEN,
        email: "ada@example.com",
      }),
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    expectFlowCookieDeleted();
  });

  it.each([
    [409, "already-linked", "google-already-linked"],
    [422, "email-unverified", "google-email-unverified"],
    [502, "google-unavailable", "google-unavailable"],
    [401, "google-rejected", "google-failed"],
    [429, undefined, "google-failed"],
    [500, undefined, "google-failed"],
    [409, "something-else", "google-failed"],
  ])("backend %i %s leads to %s", async (status, code, expected) => {
    withFlow();
    stubFetch(status, {
      message: "m",
      ...(code === undefined ? {} : { code }),
    });

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toBe(
      `/sign-in?next=%2Fdocuments%2F1&status=${expected}`,
    );
    expect(cookieStore.set).not.toHaveBeenCalled();
    expectFlowCookieDeleted();
  });

  it("a backend that cannot be reached is google-failed", async () => {
    withFlow();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("down"))),
    );

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toContain("google-failed");
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("a session answer off the schema opens no session", async () => {
    withFlow();
    stubFetch(200, { user: {} });

    const response = await callback("?code=c&state=state-value");

    expect(response.headers.get("location")).toContain("google-failed");
    expect(cookieStore.set).not.toHaveBeenCalled();
  });
  describe("intent=link (the settings' Connect Google)", () => {
    const LINK_FLOW = { ...FLOW, next: null, intent: "link" };
    const withLinkFlow = (extra: Record<string, string> = {}): void => {
      setCookies({
        "google-oauth": JSON.stringify(LINK_FLOW),
        session: "session-token",
        ...extra,
      });
    };

    it("calls pending with the session, keeps the link in google-link and goes to ?google=confirm", async () => {
      withLinkFlow();
      const fetchMock = stubFetch(200, {
        linkToken: LINK_TOKEN,
        email: "ada@gmail.example",
      });

      const response = await callback("?code=the-code&state=state-value");

      expect(response.headers.get("location")).toBe("/settings?google=confirm");
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("/account/google/pending"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            code: "the-code",
            codeVerifier: VERIFIER,
            nonce: "nonce-value",
          }),
        }),
      );
      expect(
        new Headers(
          (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers,
        ).get("authorization"),
      ).toBe("Bearer session-token");
      expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          name: "google-link",
          value: JSON.stringify({
            linkToken: LINK_TOKEN,
            email: "ada@gmail.example",
          }),
          httpOnly: true,
          path: "/",
        }),
      );
      expectFlowCookieDeleted();
    });

    it("uses the intent of the cookie only: a link flow never makes a session", async () => {
      withLinkFlow();
      stubFetch(200, SESSION_BODY);

      const response = await callback(
        "?code=c&state=state-value&intent=sign-in",
      );

      expect(response.headers.get("location")).toBe("/settings?google=failed");
      expect(cookieStore.set).not.toHaveBeenCalledWith(
        expect.objectContaining({ name: "session" }),
      );
    });

    it("access_denied is ?google=cancelled and calls nothing", async () => {
      withLinkFlow();
      const fetchMock = stubFetch(200, {});

      const response = await callback("?error=access_denied&state=state-value");

      expect(response.headers.get("location")).toBe(
        "/settings?google=cancelled",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("another error or a wrong state is ?google=failed", async () => {
      withLinkFlow();
      stubFetch(200, {});

      expect(
        (await callback("?error=server_error&state=state-value")).headers.get(
          "location",
        ),
      ).toBe("/settings?google=failed");

      withLinkFlow();

      expect(
        (await callback("?code=c&state=other")).headers.get("location"),
      ).toBe("/settings?google=failed");
    });

    it.each([
      [409, { code: "already-linked" }, "already-linked"],
      [409, { code: "identity-taken" }, "identity-taken"],
      [422, { code: "email-unverified" }, "email-unverified"],
      [502, { code: "google-unavailable" }, "unavailable"],
      [401, { code: "google-rejected" }, "failed"],
      [429, { message: "slow" }, "failed"],
    ])("a %i %j is ?google=%s", async (status, body, expected) => {
      withLinkFlow();
      stubFetch(status, body);

      const response = await callback("?code=c&state=state-value");

      expect(response.headers.get("location")).toBe(
        `/settings?google=${expected}`,
      );
      expect(cookieStore.set).not.toHaveBeenCalled();
    });

    it("a 401 (the session ended) goes to /session-expired with /settings as next", async () => {
      withLinkFlow();
      stubFetch(401, { message: "Authentication required" });

      const response = await callback("?code=c&state=state-value");

      expect(response.headers.get("location")).toBe(
        "/session-expired?next=%2Fsettings",
      );
    });

    it("no session cookie is the same", async () => {
      setCookies({ "google-oauth": JSON.stringify(LINK_FLOW) });
      const fetchMock = stubFetch(200, {});

      const response = await callback("?code=c&state=state-value");

      expect(response.headers.get("location")).toBe(
        "/session-expired?next=%2Fsettings",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
