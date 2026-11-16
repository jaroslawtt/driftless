import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spaceMemberDeleteAction } from "./space-member-delete.action";
import { spaceMemberUpdateAction } from "./space-member-update.action";
import { spaceShareLinkDeleteAction } from "./space-share-link-delete.action";
import { spaceShareLinkRegenerateAction } from "./space-share-link-regenerate.action";
import { spaceShareLinkUpdateAction } from "./space-share-link-update.action";
import { spaceSharingGetAction } from "./space-sharing-get.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const API = "http://localhost:3001";
const SPACE_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const TOKEN = "space-link-token-".padEnd(43, "x");
const GENERIC = "Something went wrong. Please try again.";
const MEMBER = {
  userId: USER_ID,
  email: "ada@example.com",
  role: "viewer",
  joinedAt: "2026-11-15T10:00:00.000Z",
};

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
): { url: string; method: string | undefined; body: unknown } => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

  return {
    url,
    method: init.method,
    body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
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

describe("space sharing actions (ADR-0020, decision 4)", () => {
  it("reads the sharing: GET /spaces/:id/sharing", async () => {
    const answer = {
      link: { token: TOKEN, role: "viewer" },
      members: [MEMBER],
    };
    const fetchMock = stubFetch(200, answer);

    expect(await spaceSharingGetAction(SPACE_ID)).toEqual({
      status: "success",
      data: answer,
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: `${API}/spaces/${SPACE_ID}/sharing`,
      method: "GET",
    });
  });

  it("turns the link on or changes its role: PUT /spaces/:id/share-link", async () => {
    const fetchMock = stubFetch(200, { token: TOKEN, role: "editor" });

    expect(
      await spaceShareLinkUpdateAction(SPACE_ID, { role: "editor" }),
    ).toEqual({ status: "success", data: { token: TOKEN, role: "editor" } });
    expect(getRequest(fetchMock)).toEqual({
      url: `${API}/spaces/${SPACE_ID}/share-link`,
      method: "PUT",
      body: { role: "editor" },
    });
  });

  it("refuses a role outside the two and an id that is no UUID before any request", async () => {
    const fetchMock = stubFetch(200, { token: TOKEN, role: "editor" });

    expect(
      await spaceShareLinkUpdateAction(SPACE_ID, { role: "owner" as "viewer" }),
    ).toEqual({ status: "error", reason: "invalid", message: GENERIC });
    expect(await spaceShareLinkDeleteAction("not-a-uuid")).toEqual({
      status: "error",
      reason: "invalid",
      message: GENERIC,
    });
    expect(await spaceMemberDeleteAction(SPACE_ID, "not-a-uuid")).toMatchObject(
      { status: "error", reason: "invalid" },
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resets and deletes the link", async () => {
    let fetchMock = stubFetch(200, { token: TOKEN, role: "viewer" });

    await spaceShareLinkRegenerateAction(SPACE_ID);
    expect(getRequest(fetchMock)).toMatchObject({
      url: `${API}/spaces/${SPACE_ID}/share-link/regenerate`,
      method: "POST",
    });

    fetchMock = stubFetch(204);

    expect(await spaceShareLinkDeleteAction(SPACE_ID)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: `${API}/spaces/${SPACE_ID}/share-link`,
      method: "DELETE",
    });
  });

  it("changes and removes a member", async () => {
    let fetchMock = stubFetch(200, { ...MEMBER, role: "editor" });

    expect(
      await spaceMemberUpdateAction(SPACE_ID, USER_ID, { role: "editor" }),
    ).toMatchObject({ status: "success", data: { role: "editor" } });
    expect(getRequest(fetchMock)).toEqual({
      url: `${API}/spaces/${SPACE_ID}/members/${USER_ID}`,
      method: "PATCH",
      body: { role: "editor" },
    });

    fetchMock = stubFetch(204);

    expect(await spaceMemberDeleteAction(SPACE_ID, USER_ID)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: `${API}/spaces/${SPACE_ID}/members/${USER_ID}`,
      method: "DELETE",
    });
  });

  it("maps 403, 404 and the member-limit 409 to reasons with the backend's message", async () => {
    stubFetch(403, { message: "No permission" });
    expect(await spaceSharingGetAction(SPACE_ID)).toEqual({
      status: "error",
      reason: "forbidden",
      message: "No permission",
    });

    stubFetch(404, { message: "Space not found" });
    expect(await spaceShareLinkRegenerateAction(SPACE_ID)).toMatchObject({
      reason: "not-found",
    });

    stubFetch(409, { message: "Too many", code: "member-limit" });
    expect(
      await spaceMemberUpdateAction(SPACE_ID, USER_ID, { role: "editor" }),
    ).toEqual({ status: "error", reason: "member-limit", message: "Too many" });
  });

  it("an answer off the schema is the generic error", async () => {
    stubFetch(200, { link: null });

    expect(await spaceSharingGetAction(SPACE_ID)).toMatchObject({
      status: "error",
      message: GENERIC,
    });
  });
});
