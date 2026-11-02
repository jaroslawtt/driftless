import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userSessionAction } from "./user-session.action";

// Кто владелец сессии этого браузера — для Sign out (ревью безопасности
// PR #84, ADR-0014, решение 7): ответ — только id и email, никогда токен,
// и никаких перенаправлений, даже на 401.

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "raw-session-token";

const cookieStore = {
  get: vi.fn((name: string) => {
    return name === "session" ? { name, value: TOKEN } : undefined;
  }),
  set: vi.fn(),
  delete: vi.fn(),
};

const ME_RESPONSE = {
  user: {
    id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
    email: "ada@example.com",
    fullName: "Ada Lovelace",
  },
};

const stubFetch = (
  respond: () => Promise<Response>,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(respond);

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("userSessionAction", () => {
  it("GET /auth/me с токеном cookie — { userId, email }, без токена в ответе", async () => {
    const fetchMock = stubFetch(() =>
      Promise.resolve(Response.json(ME_RESPONSE)),
    );

    const result = await userSessionAction();

    expect(result).toEqual({
      status: "success",
      userId: ME_RESPONSE.user.id,
      email: ME_RESPONSE.user.email,
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toContain("/auth/me");
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it("401 — unavailable, без перенаправления; cookie на месте", async () => {
    stubFetch(() =>
      Promise.resolve(
        Response.json({ message: "Authentication required" }, { status: 401 }),
      ),
    );

    expect(await userSessionAction()).toEqual({ status: "unavailable" });
    expect(redirect).not.toHaveBeenCalled();
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("нет cookie — unavailable, запроса нет", async () => {
    cookieStore.get.mockReturnValueOnce(undefined);

    const fetchMock = stubFetch(() =>
      Promise.resolve(Response.json(ME_RESPONSE)),
    );

    expect(await userSessionAction()).toEqual({ status: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("500, backend недоступен, ответ не по схеме — unavailable", async () => {
    stubFetch(() =>
      Promise.resolve(Response.json({ message: "boom" }, { status: 500 })),
    );
    expect(await userSessionAction()).toEqual({ status: "unavailable" });

    stubFetch(() => Promise.reject(new TypeError("fetch failed")));
    expect(await userSessionAction()).toEqual({ status: "unavailable" });

    stubFetch(() => Promise.resolve(Response.json({ user: { id: 1 } })));
    expect(await userSessionAction()).toEqual({ status: "unavailable" });
    expect(redirect).not.toHaveBeenCalled();
  });
});
