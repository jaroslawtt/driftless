// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAvatarResponse } from "./get-avatar-response";
import { requestApiStreamWithSession } from "~/libs/packages/session/session";

vi.mock("~/libs/packages/session/session", () => ({
  requestApiStreamWithSession: vi.fn(),
}));

const USER_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const quoted = (value: string): string => `"${value}"`;
const request = (headers: Record<string, string> = {}): Request =>
  new Request(`http://127.0.0.1/api/users/${USER_ID}/avatar?v=3`, {
    headers,
  });
const stream = vi.mocked(requestApiStreamWithSession);

beforeEach(() => {
  stream.mockReset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("getAvatarResponse (ADR-0024, decision 9)", () => {
  it("streams the picture with only the type, length, ETag, cache and security headers", async () => {
    stream.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "Cache-Control": "private, no-cache",
          "Content-Length": "3",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Content-Type": "image/webp",
          ETag: quoted("abc"),
          "Set-Cookie": "backend=1",
          "X-Content-Type-Options": "nosniff",
          "X-Powered-By": "Hono",
        },
      }),
    );

    const response = await getAvatarResponse(
      request({ cookie: "session=x", "if-none-match": quoted("old") }),
      USER_ID,
    );

    expect(response.status).toBe(200);
    expect([...response.headers.keys()].sort()).toEqual([
      "cache-control",
      "content-length",
      "content-security-policy",
      "content-type",
      "etag",
      "x-content-type-options",
    ]);
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("etag")).toBe(quoted("abc"));
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);

    const [path, init] = stream.mock.calls[0] ?? [];
    const sent = new Headers(init?.headers);

    expect(path).toBe(`/users/${USER_ID}/avatar`);
    expect(init?.method).toBe("GET");
    // Only the validator goes to the backend, never the browser's cookie.
    expect([...sent.keys()]).toEqual(["if-none-match"]);
  });

  it("passes a 304 with its ETag and no body", async () => {
    stream.mockResolvedValue(
      new Response(null, {
        status: 304,
        headers: { ETag: quoted("abc"), "Cache-Control": "private, no-cache" },
      }),
    );

    const response = await getAvatarResponse(request(), USER_ID);

    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(quoted("abc"));
    expect(response.body).toBeNull();
  });

  it("passes the backend's 404 on, so the page draws initials", async () => {
    stream.mockResolvedValue(
      Response.json({ message: "Avatar not found" }, { status: 404 }),
    );

    const response = await getAvatarResponse(request(), USER_ID);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Avatar not found" });
  });

  it("answers its own 401 without a session and 404 for an id that is no UUID, with no backend call for the latter", async () => {
    stream.mockResolvedValue({ status: "unauthorized" });

    expect((await getAvatarResponse(request(), USER_ID)).status).toBe(401);

    stream.mockClear();

    const notFound = await getAvatarResponse(request(), "../account");

    expect(notFound.status).toBe(404);
    expect(stream).not.toHaveBeenCalled();
  });
});
