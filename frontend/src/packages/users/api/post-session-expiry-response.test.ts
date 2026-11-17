import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postSessionExpiryResponse } from "./post-session-expiry-response";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
const EXPIRES_AT = "2026-12-01T10:00:00.000Z";

const stubFetch = (response: Response): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(response)),
  );
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: "raw-token" } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("POST /api/session/expiry", () => {
  it("sets the marker cookie and answers the expiry, uncached", async () => {
    stubFetch(
      Response.json({
        user: { id: "u", email: "a@b.co", fullName: "Ada" },
        session: { expiresAt: EXPIRES_AT },
      }),
    );

    const response = await postSessionExpiryResponse();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      expiresAt: new Date(EXPIRES_AT).getTime(),
    });
    expect(cookieStore.set).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "session-expires", httpOnly: false }),
    );
  });

  it("answers its own 401 with no cookie touched and no redirect", async () => {
    stubFetch(Response.json({ message: "no" }, { status: 401 }));

    const response = await postSessionExpiryResponse();

    expect(response.status).toBe(401);
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("answers 502 when the backend gives no expiry", async () => {
    stubFetch(
      Response.json({ user: { id: "u", email: "a@b.co", fullName: "Ada" } }),
    );

    expect((await postSessionExpiryResponse()).status).toBe(502);
  });
});
