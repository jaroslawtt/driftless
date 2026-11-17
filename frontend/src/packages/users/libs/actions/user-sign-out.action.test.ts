import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userSignOutAction } from "./user-sign-out.action";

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

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("userSignOutAction", () => {
  it("на 204 от backend удаляет cookie и уводит на sign-in", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(userSignOutAction()).rejects.toThrow("NEXT_REDIRECT /sign-in");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toMatch(/\/auth\/sign-out$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
    expect(cookieStore.delete).toHaveBeenCalledWith(
      expect.objectContaining({ name: "session", path: "/" }),
    );
  });

  it("backend недоступен — cookie всё равно удаляется", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    await expect(userSignOutAction()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    // `session` and its expiry marker.
    expect(cookieStore.delete).toHaveBeenCalledTimes(2);
  });
});
