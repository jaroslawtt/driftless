import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountAvatarRemoveAction } from "./account-avatar-remove.action";
import { accountAvatarUploadAction } from "./account-avatar-upload.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const stubFetch = (response: Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const form = (blob: Blob | null): FormData => {
  const data = new FormData();

  if (blob !== null) {
    data.append("avatar", blob, "avatar.webp");
  }

  return data;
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

describe("accountAvatarUploadAction (ADR-0024, decision 9)", () => {
  it("sends the picture's bytes as the body of PUT /account/avatar with its length and the session", async () => {
    const fetchMock = stubFetch(Response.json({ avatarVersion: 4 }));
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3]);

    const result = await accountAvatarUploadAction(
      form(new Blob([bytes], { type: "image/webp" })),
    );

    expect(result).toEqual({ status: "success", data: { avatarVersion: 4 } });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);

    expect(url).toBe("http://localhost:3001/account/avatar");
    expect(init.method).toBe("PUT");
    expect(headers.get("authorization")).toBe("Bearer raw-token");
    expect(headers.get("content-length")).toBe(String(bytes.byteLength));
    expect([...new Uint8Array(init.body as ArrayBuffer)]).toEqual([...bytes]);
  });

  it("refuses a missing, an empty and a too large picture before any request", async () => {
    const fetchMock = stubFetch(Response.json({ avatarVersion: 1 }));

    for (const data of [
      form(null),
      form(new Blob([])),
      form(new Blob([new Uint8Array(512 * 1024 + 1)])),
    ]) {
      expect(await accountAvatarUploadAction(data)).toMatchObject({
        status: "error",
        reason: "invalid",
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps the backend's 413 and 422 to invalid, 429 to rate-limited and an unreachable backend to unreachable", async () => {
    stubFetch(
      Response.json(
        { code: "invalid-avatar", message: "The picture must be…" },
        { status: 422 },
      ),
    );

    expect(
      await accountAvatarUploadAction(form(new Blob([new Uint8Array(4)]))),
    ).toMatchObject({ status: "error", reason: "invalid" });

    stubFetch(
      Response.json({ message: "Too many attempts." }, { status: 429 }),
    );

    expect(
      await accountAvatarUploadAction(form(new Blob([new Uint8Array(4)]))),
    ).toMatchObject({ status: "error", reason: "rate-limited" });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    expect(
      await accountAvatarUploadAction(form(new Blob([new Uint8Array(4)]))),
    ).toMatchObject({ status: "error", reason: "unreachable" });
  });

  it("redirects a 401 to /session-expired with /settings as next", async () => {
    stubFetch(
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      accountAvatarUploadAction(form(new Blob([new Uint8Array(4)]))),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired?next=%2Fsettings");
  });

  it("refuses an answer off the schema", async () => {
    stubFetch(Response.json({ avatarVersion: "4", extra: true }));

    expect(
      await accountAvatarUploadAction(form(new Blob([new Uint8Array(4)]))),
    ).toMatchObject({ status: "error", reason: "error" });
  });
});

describe("accountAvatarRemoveAction", () => {
  it("sends DELETE /account/avatar; 204 is success", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));

    expect(await accountAvatarRemoveAction()).toEqual({
      status: "success",
      data: null,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe("http://localhost:3001/account/avatar");
    expect(init.method).toBe("DELETE");
  });
});
