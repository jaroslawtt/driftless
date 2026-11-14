import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { documentVersionCreateAction } from "./document-version-create.action";
import { documentVersionDeleteAction } from "./document-version-delete.action";
import { documentVersionGetAction } from "./document-version-get.action";
import { documentVersionsListAction } from "./document-versions-list.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const VERSION_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const GENERATION = "7a1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const GENERIC = "Something went wrong. Please try again.";
const LIMIT_MESSAGE =
  "Protected history limit reached; the owner can delete protected versions";

const METADATA = {
  id: VERSION_ID,
  documentId: DOCUMENT_ID,
  historySequence: 3,
  createdAt: "2026-11-01T10:00:00.000Z",
  schemaVersion: "1",
  contentHash: "a".repeat(64),
  contentBytes: 120,
  kind: "named",
  name: "Before review",
  checkpointCreatorId: null,
  sourceGeneration: GENERATION,
};

const CONTENT = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }],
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

describe("document version actions", () => {
  it("lists a page and passes the cursor", async () => {
    const fetchMock = stubFetch(200, {
      items: [METADATA],
      nextCursor: "2",
      restoreEnabled: false,
    });

    const result = await documentVersionsListAction(DOCUMENT_ID, "3");

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/documents/${DOCUMENT_ID}/versions?before=3`,
      method: "GET",
    });
    expect(result).toMatchObject({
      status: "success",
      data: { nextCursor: "2", restoreEnabled: false },
    });
  });

  it("refuses a bad cursor and a bad id without a request", async () => {
    const fetchMock = stubFetch(200, {});

    const cursor = await documentVersionsListAction(DOCUMENT_ID, "0");
    const id = await documentVersionGetAction("nope", VERSION_ID);

    expect(cursor).toMatchObject({ status: "error", reason: "invalid" });
    expect(id).toMatchObject({ status: "error", reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads a version, compatible or not", async () => {
    stubFetch(200, { version: METADATA, compatible: true, content: CONTENT });
    expect(
      await documentVersionGetAction(DOCUMENT_ID, VERSION_ID),
    ).toMatchObject({ status: "success", data: { compatible: true } });

    stubFetch(200, {
      version: METADATA,
      compatible: false,
      reason: "unsupported-schema",
    });
    expect(
      await documentVersionGetAction(DOCUMENT_ID, VERSION_ID),
    ).toMatchObject({ status: "success", data: { compatible: false } });
  });

  it("creates a checkpoint with the trimmed name", async () => {
    const fetchMock = stubFetch(201, {
      version: METADATA,
      compatible: true,
      content: CONTENT,
    });

    const result = await documentVersionCreateAction(DOCUMENT_ID, {
      name: "  Before review  ",
    });

    expect(getRequest(fetchMock)).toMatchObject({
      method: "POST",
      body: { name: "Before review" },
    });
    expect(result.status).toBe("success");
  });

  it("refuses a blank name without a request", async () => {
    const fetchMock = stubFetch(201, {});

    expect(
      await documentVersionCreateAction(DOCUMENT_ID, { name: "   " }),
    ).toMatchObject({ status: "error", reason: "invalid", message: GENERIC });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes with an explicit confirmation and takes a 204", async () => {
    const fetchMock = stubFetch(204);

    const result = await documentVersionDeleteAction(DOCUMENT_ID, VERSION_ID);

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/documents/${DOCUMENT_ID}/versions/${VERSION_ID}`,
      method: "DELETE",
      body: { confirm: true },
    });
    expect(result).toEqual({ status: "success", data: null });
  });

  it.each([
    [403, "No", "forbidden"],
    [404, "No", "not-found"],
    [422, "No", "invalid"],
    [409, LIMIT_MESSAGE, "limit"],
    [409, "Version is reserved by an unfinished restore", "reserved"],
    [409, "Unarchive the document before changing history", "inactive"],
    [500, "No", "error"],
  ])("maps %i %s to %s", async (status, message, reason) => {
    stubFetch(status, { message });

    expect(
      await documentVersionDeleteAction(DOCUMENT_ID, VERSION_ID),
    ).toMatchObject({ status: "error", reason });
  });

  it("answers an off-schema body with the generic error", async () => {
    stubFetch(200, { items: "nope" });

    expect(await documentVersionsListAction(DOCUMENT_ID)).toEqual({
      status: "error",
      reason: "error",
      message: GENERIC,
    });
  });
});
