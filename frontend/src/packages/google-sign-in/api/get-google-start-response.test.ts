import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGoogleStartResponse } from "./get-google-start-response";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
const GOOGLE_URL = "https://accounts.google.com/o/oauth2/v2/auth?client_id=x";
const AUTHORIZATION = {
  url: GOOGLE_URL,
  state: "state-value",
  nonce: "nonce-value",
  codeVerifier: "verifier-value",
};

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const start = (query = ""): Promise<Response> => {
  return getGoogleStartResponse(
    new Request(`http://127.0.0.1:3100/api/auth/google/start${query}`),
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
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/auth/google/start", () => {
  it("keeps the flow in an httpOnly cookie of the handlers' path and redirects to Google", async () => {
    const fetchMock = stubFetch(200, AUTHORIZATION);

    const response = await start("?next=/documents/1");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(GOOGLE_URL);
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith({
      name: "google-oauth",
      value: JSON.stringify({
        state: "state-value",
        nonce: "nonce-value",
        codeVerifier: "verifier-value",
        next: "/documents/1",
        intent: "sign-in",
      }),
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/api/auth/google",
      maxAge: 600,
    });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("/auth/google/authorization"),
      expect.objectContaining({
        method: "POST",
        body: "{}",
        headers: expect.objectContaining({
          "X-Driftless-Client-Address": "203.0.113.7",
        }),
      }),
    );
  });

  it("is not Secure in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    stubFetch(200, AUTHORIZATION);

    await start();

    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({ secure: false }),
    );
  });

  it.each([
    ["//evil.example", null],
    ["https://evil.example", null],
    ["/\\evil.example", null],
  ])("drops an unsafe next (%s)", async (next, expected) => {
    stubFetch(200, AUTHORIZATION);

    await start(`?next=${encodeURIComponent(next)}`);

    const [{ value }] = cookieStore.set.mock.calls[0] as [{ value: string }];

    expect((JSON.parse(value) as { next: null | string }).next).toBe(expected);
  });

  it("treats any intent as a plain sign-in", async () => {
    stubFetch(200, AUTHORIZATION);

    await start("?intent=link");

    const [{ value }] = cookieStore.set.mock.calls[0] as [{ value: string }];

    expect((JSON.parse(value) as { intent: string }).intent).toBe("sign-in");
  });

  it("with Google off (404) goes to sign-in with google-unavailable and sets no cookie", async () => {
    stubFetch(404, { message: "Not found" });

    const response = await start("?next=/documents/1");

    expect(response.headers.get("location")).toBe(
      "/sign-in?next=%2Fdocuments%2F1&status=google-unavailable",
    );
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("answers an unexpected failure with google-failed", async () => {
    stubFetch(500, { message: "boom" });

    const response = await start();

    expect(response.headers.get("location")).toBe(
      "/sign-in?status=google-failed",
    );
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it("answers a backend answer off the schema with google-failed", async () => {
    stubFetch(200, { url: "not a url" });

    const response = await start();

    expect(response.headers.get("location")).toBe(
      "/sign-in?status=google-failed",
    );
    expect(cookieStore.set).not.toHaveBeenCalled();
  });
});
