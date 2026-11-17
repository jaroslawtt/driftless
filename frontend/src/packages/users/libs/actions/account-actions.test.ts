import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountEmailChangeAction } from "./account-email-change.action";
import { accountPasswordChangeAction } from "./account-password-change.action";
import { accountProfileUpdateAction } from "./account-profile-update.action";
import { accountSessionRevokeAction } from "./account-session-revoke.action";
import { accountSessionsListAction } from "./account-sessions-list.action";
import { accountSessionsRevokeOthersAction } from "./account-sessions-revoke-others.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SESSION_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const GENERIC = "Something went wrong. Please try again.";
const SESSION = {
  id: SESSION_ID,
  userAgent: "Firefox",
  createdAt: "2026-11-16T10:00:00.000Z",
  lastUsedAt: "2026-11-17T10:00:00.000Z",
  isCurrent: true,
};
const PASSWORDS = { currentPassword: "lovelace1", newPassword: "babbage42" };

const stubFetch = (
  status: number,
  body?: unknown,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status })
        : Response.json(body, { status }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const getRequest = (
  fetchMock: ReturnType<typeof vi.fn>,
): {
  url: string;
  method: string | undefined;
  body: unknown;
  authorization: string | null;
} => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

  return {
    url,
    method: init.method,
    body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    authorization: new Headers(init.headers).get("authorization"),
  };
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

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

describe("account actions", () => {
  it("change the password with the session; 204 is success", async () => {
    const fetchMock = stubFetch(204);

    expect(await accountPasswordChangeAction(PASSWORDS)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock)).toEqual({
      url: "http://localhost:3001/account/password",
      method: "POST",
      body: PASSWORDS,
      authorization: "Bearer raw-token",
    });
  });

  it("a wrong current password (403 wrong-password) is its own reason and no redirect", async () => {
    stubFetch(403, {
      code: "wrong-password",
      message: "The current password is incorrect",
    });

    expect(await accountPasswordChangeAction(PASSWORDS)).toEqual({
      status: "error",
      reason: "wrong-password",
      message: "The current password is incorrect",
    });
  });

  it("a 401 goes to /session-expired with /settings as next", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(accountSessionsListAction()).rejects.toThrow(
      "NEXT_REDIRECT /session-expired?next=%2Fsettings",
    );
  });

  it("a weak new password and a malformed id send nothing", async () => {
    const fetchMock = stubFetch(204);

    expect(
      await accountPasswordChangeAction({ ...PASSWORDS, newPassword: "short" }),
    ).toEqual({ status: "error", reason: "invalid", message: GENERIC });
    expect(await accountSessionRevokeAction("not-a-uuid")).toEqual({
      status: "error",
      reason: "invalid",
      message: GENERIC,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists the sessions checked by the shared schema; one with a token hash is refused", async () => {
    const fetchMock = stubFetch(200, { items: [SESSION] });

    expect(await accountSessionsListAction()).toEqual({
      status: "success",
      data: { items: [SESSION] },
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: "http://localhost:3001/account/sessions",
      method: "GET",
    });

    stubFetch(200, { items: [{ ...SESSION, tokenHash: "abc" }] });

    expect(await accountSessionsListAction()).toEqual({
      status: "error",
      reason: "error",
      message: GENERIC,
    });
  });

  it("ends one session and the others; maps 404, 409 current-session and 429", async () => {
    const deleted = stubFetch(204);

    expect(await accountSessionRevokeAction(SESSION_ID)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(deleted)).toMatchObject({
      url: `http://localhost:3001/account/sessions/${SESSION_ID}`,
      method: "DELETE",
    });

    stubFetch(404, { message: "Session not found" });
    expect(await accountSessionRevokeAction(SESSION_ID)).toMatchObject({
      reason: "not-found",
    });

    stubFetch(409, { code: "current-session", message: "This is yours" });
    expect(await accountSessionRevokeAction(SESSION_ID)).toMatchObject({
      reason: "current-session",
    });

    const others = stubFetch(200, { revoked: 2 });

    expect(await accountSessionsRevokeOthersAction()).toEqual({
      status: "success",
      data: { revoked: 2 },
    });
    expect(getRequest(others)).toMatchObject({
      url: "http://localhost:3001/account/sessions/revoke-others",
      method: "POST",
    });

    stubFetch(429, { message: "Too many attempts. Try again later." });
    expect(await accountSessionsRevokeOthersAction()).toMatchObject({
      reason: "rate-limited",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    expect(await accountSessionsRevokeOthersAction()).toMatchObject({
      reason: "unreachable",
    });
  });
});

describe("account actions: name and email", () => {
  const USER = {
    id: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d",
    email: "grace@example.com",
    fullName: "Grace Hopper",
  };

  it("changes the name with PATCH; the answer is checked by the shared schema", async () => {
    const fetchMock = stubFetch(200, { user: USER });

    expect(
      await accountProfileUpdateAction({ fullName: "Grace Hopper" }),
    ).toEqual({ status: "success", data: { user: USER } });
    expect(getRequest(fetchMock)).toEqual({
      url: "http://localhost:3001/account/profile",
      method: "PATCH",
      body: { fullName: "Grace Hopper" },
      authorization: "Bearer raw-token",
    });

    stubFetch(200, { user: { ...USER, passwordHash: "x" } });
    expect(
      await accountProfileUpdateAction({ fullName: "Grace Hopper" }),
    ).toEqual({ status: "error", reason: "error", message: GENERIC });

    stubFetch(429, { message: "Too many attempts. Try again later." });
    expect(
      await accountProfileUpdateAction({ fullName: "Grace Hopper" }),
    ).toMatchObject({ reason: "rate-limited" });
  });

  it("a name the rules refuse sends nothing", async () => {
    const fetchMock = stubFetch(200, { user: USER });

    for (const fullName of ["G", "A".repeat(101), "Ada\u0007"]) {
      expect(await accountProfileUpdateAction({ fullName })).toEqual({
        status: "error",
        reason: "invalid",
        message: GENERIC,
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("changes the email with POST; 403, 409 and 422 same-email are reasons of their own", async () => {
    const payload = { email: "grace@example.com", password: "lovelace1" };
    const fetchMock = stubFetch(200, { user: USER });

    expect(await accountEmailChangeAction(payload)).toEqual({
      status: "success",
      data: { user: USER },
    });
    expect(getRequest(fetchMock)).toEqual({
      url: "http://localhost:3001/account/email",
      method: "POST",
      body: payload,
      authorization: "Bearer raw-token",
    });

    stubFetch(403, {
      code: "wrong-password",
      message: "The current password is incorrect",
    });
    expect(await accountEmailChangeAction(payload)).toMatchObject({
      reason: "wrong-password",
    });

    stubFetch(409, { message: "An account with this email already exists" });
    expect(await accountEmailChangeAction(payload)).toEqual({
      status: "error",
      reason: "email-taken",
      message: "An account with this email already exists",
    });

    stubFetch(422, {
      code: "same-email",
      message: "This is already the email of your account",
    });
    expect(await accountEmailChangeAction(payload)).toMatchObject({
      reason: "same-email",
    });

    stubFetch(422, { message: "Invalid email payload" });
    expect(await accountEmailChangeAction(payload)).toMatchObject({
      reason: "invalid",
    });
  });

  it("an address the rules refuse, or no password, sends nothing", async () => {
    const fetchMock = stubFetch(200, { user: USER });

    expect(
      await accountEmailChangeAction({ email: "nope", password: "lovelace1" }),
    ).toMatchObject({ reason: "invalid" });
    expect(
      await accountEmailChangeAction({
        email: "grace@example.com",
        password: "",
      }),
    ).toMatchObject({ reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
