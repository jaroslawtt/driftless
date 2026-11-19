import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { googleLinkCancelAction } from "./google-link-cancel.action";
import { googleLinkAction } from "./google-link.action";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
const LINK_TOKEN = "L".repeat(43);
const SESSION_BODY = {
  user: { id: "user-1", email: "ada@example.com", fullName: "Ada" },
  session: { token: "raw-token", expiresAt: "2026-12-01T10:00:00.000Z" },
};

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const withLinkCookie = (): void => {
  cookieStore.get.mockImplementation((name: string) => {
    return name === "google-link"
      ? {
          name,
          value: JSON.stringify({
            linkToken: LINK_TOKEN,
            email: "ada@example.com",
          }),
        }
      : undefined;
  });
};

const expectLinkCookieDeleted = (): void => {
  expect(cookieStore.delete).toHaveBeenCalledWith(
    expect.objectContaining({ name: "google-link", path: "/" }),
  );
};

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(
    new Headers({
      "user-agent": "Mozilla/5.0 Test",
      "x-forwarded-for": "203.0.113.7",
    }) as unknown as Awaited<ReturnType<typeof headers>>,
  );
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockReset();
  withLinkCookie();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("googleLinkAction", () => {
  it("sends the cookie's token with the password, opens the session and drops the cookie", async () => {
    const fetchMock = stubFetch(200, SESSION_BODY);

    const result = await googleLinkAction("lovelace1", null);

    expect(result).toEqual({ status: "success" });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("/auth/google/link"),
      expect.objectContaining({
        body: JSON.stringify({ linkToken: LINK_TOKEN, password: "lovelace1" }),
        headers: expect.objectContaining({
          "X-Driftless-Client-Address": "203.0.113.7",
          "X-Driftless-User-Agent": "Mozilla/5.0 Test",
        }),
      }),
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: "session", value: "raw-token" }),
    );
    expectLinkCookieDeleted();
    expect(JSON.stringify(result)).not.toContain("raw-token");
  });

  it("with no cookie goes back to sign-in as an expired request, calling nothing", async () => {
    cookieStore.get.mockReset();
    const fetchMock = stubFetch(200, SESSION_BODY);

    const result = await googleLinkAction("lovelace1", "/documents/1");

    expect(result).toEqual({
      status: "redirect",
      path: "/sign-in?next=%2Fdocuments%2F1&status=google-link-expired",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, undefined, "That password isn't right. Try again."],
    [422, undefined, "That password isn't right. Try again."],
    [429, undefined, "Too many attempts. Try again later."],
    [500, undefined, "Something went wrong. Please try again."],
  ])(
    "backend %i stays on the screen and keeps the link",
    async (status, code, message) => {
      stubFetch(status, {
        message: "m",
        ...(code === undefined ? {} : { code }),
      });

      const result = await googleLinkAction("wrong", null);

      expect(result).toEqual({ status: "error", message });
      expect(cookieStore.delete).not.toHaveBeenCalled();
      expect(cookieStore.set).not.toHaveBeenCalled();
    },
  );

  it.each([
    [404, "link-expired", "google-link-expired"],
    [409, "account-changed", "google-link-expired"],
    [409, "already-linked", "google-already-linked"],
    [409, "identity-taken", "google-identity-taken"],
    [409, "other", "google-failed"],
  ])(
    "backend %i %s spent the link: cookie dropped, %s",
    async (status, code, expected) => {
      stubFetch(status, { message: "m", code });

      const result = await googleLinkAction("lovelace1", null);

      expect(result).toEqual({
        status: "redirect",
        path: `/sign-in?status=${expected}`,
      });
      expectLinkCookieDeleted();
      expect(cookieStore.set).not.toHaveBeenCalled();
    },
  );

  it("a backend that cannot be reached keeps the link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("down"))),
    );

    const result = await googleLinkAction("lovelace1", null);

    expect(result.status).toBe("error");
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });
});

describe("googleLinkCancelAction", () => {
  it("deletes the google-link cookie", async () => {
    await googleLinkCancelAction();

    expectLinkCookieDeleted();
  });
});
