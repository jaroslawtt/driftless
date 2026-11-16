import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationPreferencesGetAction } from "./notification-preferences-get.action";
import { notificationPreferencesUpdateAction } from "./notification-preferences-update.action";
import { notificationReadAction } from "./notification-read.action";
import { notificationsListAction } from "./notifications-list.action";
import { notificationsReadAllAction } from "./notifications-read-all.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const NOTIFICATION_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const GENERIC = "Something went wrong. Please try again.";

const NOTIFICATION = {
  id: NOTIFICATION_ID,
  type: "mention",
  actor: { id: DOCUMENT_ID, fullName: "Ada Lovelace" },
  document: { id: DOCUMENT_ID, title: "Plan" },
  space: null,
  threadId: DOCUMENT_ID,
  commentId: DOCUMENT_ID,
  role: null,
  count: 1,
  createdAt: "2026-11-16T10:00:00.000Z",
  lastAt: "2026-11-16T10:00:00.000Z",
  readAt: null,
};

const PREFERENCES = {
  preferences: [
    { type: "mention", inApp: true },
    { type: "comment-reply", inApp: true },
    { type: "document-access", inApp: false },
    { type: "space-access", inApp: true },
    { type: "document-restored", inApp: true },
  ],
};

const stubFetch = (
  status: number,
  body?: unknown,
  headers?: Record<string, string>,
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status, ...(headers ? { headers } : {}) })
        : Response.json(body, { status, ...(headers ? { headers } : {}) }),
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

describe("notification actions", () => {
  it("lists a page with the session, and passes the cursor on", async () => {
    const answer = { items: [NOTIFICATION], nextCursor: null, unreadCount: 1 };
    const fetchMock = stubFetch(200, answer);

    const result = await notificationsListAction();

    expect(getRequest(fetchMock)).toMatchObject({
      url: "http://localhost:3001/notifications",
      method: "GET",
      authorization: "Bearer raw-token",
    });
    expect(result).toEqual({ status: "success", data: answer });

    const cursor = `2026-11-16T10:00:00.123456Z_${NOTIFICATION_ID}`;
    const next = stubFetch(200, answer);

    await notificationsListAction(cursor);
    expect(getRequest(next).url).toBe(
      `http://localhost:3001/notifications?before=${encodeURIComponent(cursor)}`,
    );
  });

  it("refuses a bad cursor and a bad id without a request", async () => {
    const fetchMock = stubFetch(200, {});

    expect(await notificationsListAction("x")).toMatchObject({
      status: "error",
      reason: "invalid",
      message: GENERIC,
    });
    expect(await notificationReadAction("not-a-uuid")).toMatchObject({
      status: "error",
      reason: "invalid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an answer off the shared schema is the generic error", async () => {
    stubFetch(200, { items: [{ id: "x" }], nextCursor: null, unreadCount: 1 });

    expect(await notificationsListAction()).toEqual({
      status: "error",
      reason: "error",
      message: GENERIC,
    });
  });

  it("marks one notification read: POST on its path, 204 is null data", async () => {
    const fetchMock = stubFetch(204);

    const result = await notificationReadAction(NOTIFICATION_ID);

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/notifications/${NOTIFICATION_ID}/read`,
      method: "POST",
    });
    expect(result).toEqual({ status: "success", data: null });
  });

  it("marks all read with POST /notifications/read-all", async () => {
    const fetchMock = stubFetch(204);

    expect(await notificationsReadAllAction()).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: "http://localhost:3001/notifications/read-all",
      method: "POST",
    });
  });

  it("maps 404, 422 and 429 to reasons, and a lost call to unreachable", async () => {
    stubFetch(404, { message: "Notification not found" });
    expect(await notificationReadAction(NOTIFICATION_ID)).toEqual({
      status: "error",
      reason: "not-found",
      message: "Notification not found",
    });

    stubFetch(422, { message: "Invalid notification payload" });
    expect(await notificationsReadAllAction()).toMatchObject({
      reason: "invalid",
    });

    stubFetch(429, { message: "Too many requests" }, { "Retry-After": "2" });
    expect(await notificationsReadAllAction()).toMatchObject({
      reason: "rate-limited",
    });

    stubFetch(500, { message: "boom" });
    expect(await notificationsReadAllAction()).toMatchObject({
      reason: "error",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    expect(await notificationsReadAllAction()).toMatchObject({
      reason: "unreachable",
    });
  });

  it("a 401 redirects to /session-expired and returns nothing", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(notificationsReadAllAction()).rejects.toThrow(
      "NEXT_REDIRECT /session-expired",
    );
  });

  it("reads preferences and updates one type, sending only that type", async () => {
    const getFetch = stubFetch(200, PREFERENCES);

    expect(await notificationPreferencesGetAction()).toEqual({
      status: "success",
      data: PREFERENCES,
    });
    expect(getRequest(getFetch)).toMatchObject({
      url: "http://localhost:3001/notifications/preferences",
      method: "GET",
    });

    const putFetch = stubFetch(200, PREFERENCES);

    const result = await notificationPreferencesUpdateAction(
      "document-access",
      false,
    );

    expect(getRequest(putFetch)).toMatchObject({
      url: "http://localhost:3001/notifications/preferences",
      method: "PUT",
      body: { preferences: [{ type: "document-access", inApp: false }] },
    });
    expect(result).toEqual({ status: "success", data: PREFERENCES });
  });
});
