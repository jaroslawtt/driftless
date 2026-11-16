import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSpaces } from "../../api/get-spaces";
import { documentsMoveAction } from "./documents-move.action";
import { spaceCreateAction } from "./space-create.action";
import { spaceDeleteAction } from "./space-delete.action";
import { spaceFolderCreateAction } from "./space-folder-create.action";
import { spaceFolderDeleteAction } from "./space-folder-delete.action";
import { spaceFolderRenameAction } from "./space-folder-rename.action";
import { spaceRenameAction } from "./space-rename.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const SPACE_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const FOLDER_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const DOCUMENT_ID = "5a1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const GENERIC = "Something went wrong. Please try again.";
const NOW = "2026-11-15T10:00:00.000Z";

const FOLDER = { id: FOLDER_ID, name: "Q4", createdAt: NOW, updatedAt: NOW };
const SPACE = {
  id: SPACE_ID,
  name: "Plans",
  createdAt: NOW,
  updatedAt: NOW,
  access: "owner",
  owner: { fullName: "Ada Lovelace" },
  folders: [FOLDER],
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

describe("space actions (ADR-0020)", () => {
  it("getSpaces reads GET /spaces", async () => {
    const fetchMock = stubFetch(200, { spaces: [SPACE] });

    expect(await getSpaces()).toEqual([SPACE]);
    expect(getRequest(fetchMock)).toMatchObject({
      url: "http://localhost:3001/spaces",
      method: "GET",
    });
  });

  it("creates a space: POST /spaces with the trimmed name", async () => {
    const fetchMock = stubFetch(201, SPACE);

    const result = await spaceCreateAction("  Plans ");

    expect(getRequest(fetchMock)).toEqual({
      url: "http://localhost:3001/spaces",
      method: "POST",
      body: { name: "Plans" },
    });
    expect(result).toEqual({ status: "success", data: SPACE });
  });

  it("renames a space and a folder", async () => {
    let fetchMock = stubFetch(200, { ...SPACE, name: "Roadmaps" });

    await spaceRenameAction(SPACE_ID, "Roadmaps");
    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/spaces/${SPACE_ID}`,
      method: "PATCH",
      body: { name: "Roadmaps" },
    });

    fetchMock = stubFetch(200, FOLDER);
    await spaceFolderRenameAction(SPACE_ID, FOLDER_ID, "Q4");
    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/spaces/${SPACE_ID}/folders/${FOLDER_ID}`,
      method: "PATCH",
      body: { name: "Q4" },
    });
  });

  it("creates a folder: POST /spaces/:id/folders", async () => {
    const fetchMock = stubFetch(201, FOLDER);

    const result = await spaceFolderCreateAction(SPACE_ID, "Q4");

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/spaces/${SPACE_ID}/folders`,
      method: "POST",
      body: { name: "Q4" },
    });
    expect(result).toEqual({ status: "success", data: FOLDER });
  });

  it("deletes a space and a folder: 204 is a success with no data", async () => {
    let fetchMock = stubFetch(204);

    expect(await spaceDeleteAction(SPACE_ID)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/spaces/${SPACE_ID}`,
      method: "DELETE",
    });

    fetchMock = stubFetch(204);
    expect(await spaceFolderDeleteAction(SPACE_ID, FOLDER_ID)).toEqual({
      status: "success",
      data: null,
    });
    expect(getRequest(fetchMock).url).toBe(
      `http://localhost:3001/spaces/${SPACE_ID}/folders/${FOLDER_ID}`,
    );
  });

  it.each([
    ["", "an empty name"],
    ["   ", "a blank name"],
    ["a".repeat(101), "a name over 100 characters"],
  ])("refuses %j (%s) without a request", async (name) => {
    const fetchMock = stubFetch(201, SPACE);

    expect(await spaceCreateAction(name)).toEqual({
      status: "error",
      reason: "invalid",
      message: GENERIC,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a malformed id without a request", async () => {
    const fetchMock = stubFetch(204);

    expect(await spaceDeleteAction("not-a-uuid")).toMatchObject({
      status: "error",
      reason: "invalid",
    });
    expect(await spaceFolderDeleteAction(SPACE_ID, "nope")).toMatchObject({
      status: "error",
      reason: "invalid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, { message: "Space not found" }, "not-found"],
    [403, { message: "no" }, "forbidden"],
    [422, { message: "Invalid space payload" }, "invalid"],
    [
      409,
      { code: "space-not-empty", message: "Space still has documents" },
      "space-not-empty",
    ],
    [409, { code: "space-limit", message: "Too many spaces" }, "space-limit"],
    [
      409,
      { code: "folder-limit", message: "Too many folders" },
      "folder-limit",
    ],
    [500, { message: "Internal server error" }, "error"],
  ])("answer %i %j is the reason %s", async (status, body, reason) => {
    stubFetch(status, body);

    expect(await spaceDeleteAction(SPACE_ID)).toEqual({
      status: "error",
      reason,
      message: body.message,
    });
  });

  it("a call that never reached the backend is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );

    expect(await spaceDeleteAction(SPACE_ID)).toMatchObject({
      status: "error",
      reason: "unreachable",
    });
  });

  it("a 401 redirects to /session-expired with the page", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(spaceDeleteAction(SPACE_ID, "/?space=x")).rejects.toThrow(
      "NEXT_REDIRECT /session-expired?next=%2F%3Fspace%3Dx",
    );
  });
});

describe("documentsMoveAction (ADR-0020, decisions 3 and 6)", () => {
  it("sends one POST /documents/move with every id and the target", async () => {
    const fetchMock = stubFetch(204);

    const result = await documentsMoveAction(
      [DOCUMENT_ID, SPACE_ID],
      { spaceId: SPACE_ID, folderId: FOLDER_ID },
      "/",
    );

    expect(result).toEqual({ status: "success", data: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getRequest(fetchMock)).toEqual({
      url: "http://localhost:3001/documents/move",
      method: "POST",
      body: {
        ids: [DOCUMENT_ID, SPACE_ID],
        spaceId: SPACE_ID,
        folderId: FOLDER_ID,
      },
    });
  });

  it("takes documents out of every space with a null target", async () => {
    const fetchMock = stubFetch(204);

    await documentsMoveAction([DOCUMENT_ID], { spaceId: null, folderId: null });

    expect(getRequest(fetchMock).body).toEqual({
      ids: [DOCUMENT_ID],
      spaceId: null,
      folderId: null,
    });
  });

  it("refuses a folder without a space, no ids and a duplicate id without a request", async () => {
    const fetchMock = stubFetch(204);

    for (const call of [
      () =>
        documentsMoveAction([DOCUMENT_ID], {
          spaceId: null,
          folderId: FOLDER_ID,
        }),
      () => documentsMoveAction([], { spaceId: null, folderId: null }),
      () =>
        documentsMoveAction([DOCUMENT_ID, DOCUMENT_ID], {
          spaceId: null,
          folderId: null,
        }),
    ]) {
      expect(await call()).toMatchObject({
        status: "error",
        reason: "invalid",
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, { message: "Space not found" }, "not-found"],
    [403, { message: "no" }, "forbidden"],
    [
      409,
      { code: "document-in-trash", message: "In Trash" },
      "document-in-trash",
    ],
    [
      409,
      { code: "document-limit", message: "Space is full" },
      "document-limit",
    ],
  ])("answer %i %j is the reason %s", async (status, body, reason) => {
    stubFetch(status, body);

    expect(
      await documentsMoveAction([DOCUMENT_ID], {
        spaceId: SPACE_ID,
        folderId: null,
      }),
    ).toEqual({ status: "error", reason, message: body.message });
  });
});
