import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getUnreadCountResponse } from "./get-unread-count-response";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const stubFetch = (
  response: Response | Promise<Response>,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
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

describe("GET /api/notifications/unread-count", () => {
  it("asks the backend with the session and answers the count, uncached", async () => {
    const fetchMock = stubFetch(Response.json({ unreadCount: 7 }));

    const response = await getUnreadCountResponse();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe("http://localhost:3001/notifications/unread-count");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer raw-token",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ unreadCount: 7 });
  });

  it("answers its own 401, without a redirect, when the backend rejects the session", async () => {
    stubFetch(
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    const response = await getUnreadCountResponse();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
  });

  it("answers 401 with no backend call when there is no session cookie", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(Response.json({ unreadCount: 1 }));

    const response = await getUnreadCountResponse();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes a 429 on with its Retry-After", async () => {
    stubFetch(
      Response.json(
        { message: "Too many requests" },
        { status: 429, headers: { "Retry-After": "1" } },
      ),
    );

    const response = await getUnreadCountResponse();

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1");
  });

  it("answers 502 for another failure and for an answer off the schema", async () => {
    stubFetch(Response.json({ message: "boom" }, { status: 500 }));
    expect((await getUnreadCountResponse()).status).toBe(502);

    stubFetch(Response.json({ unreadCount: "many" }));
    expect((await getUnreadCountResponse()).status).toBe(502);

    stubFetch(Response.json({ unreadCount: 1, extra: true }));
    expect((await getUnreadCountResponse()).status).toBe(502);
  });
});
