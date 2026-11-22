import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountPublicationsListAction } from "./account-publications-list.action";
import { documentPublicationGetAction } from "./document-publication-get.action";
import { documentPublicationPublishAction } from "./document-publication-publish.action";
import { documentPublicationUnpublishAction } from "./document-publication-unpublish.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const TOKEN = "published-page-token-".padEnd(43, "c");
const GENERIC = "Something went wrong. Please try again.";
const PUBLICATION = {
  token: TOKEN,
  publishedAt: "2026-11-22T10:00:00.000Z",
  updatedAt: "2026-11-22T10:30:00.000Z",
  isCurrent: true,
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

describe("document publication actions", () => {
  it("reads the publication of a document", async () => {
    const fetchMock = stubFetch(200, { publication: PUBLICATION });

    const result = await documentPublicationGetAction(DOCUMENT_ID);

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/documents/${DOCUMENT_ID}/publication`,
      method: "GET",
    });
    expect(result).toEqual({
      status: "success",
      data: { publication: PUBLICATION },
    });
  });

  it("a 404 of the read is not-found (publishing is off)", async () => {
    stubFetch(404, { message: "Not found" });

    expect(await documentPublicationGetAction(DOCUMENT_ID)).toMatchObject({
      status: "error",
      reason: "not-found",
    });
  });

  it("publishes with PUT and an empty body and returns the publication", async () => {
    const fetchMock = stubFetch(201, { publication: PUBLICATION });

    const result = await documentPublicationPublishAction(DOCUMENT_ID);

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/documents/${DOCUMENT_ID}/publication`,
      method: "PUT",
      body: {},
    });
    expect(result).toEqual({ status: "success", data: PUBLICATION });
  });

  it("unpublishes with DELETE, 204", async () => {
    const fetchMock = stubFetch(204);

    const result = await documentPublicationUnpublishAction(DOCUMENT_ID);

    expect(getRequest(fetchMock)).toMatchObject({
      url: `http://localhost:3001/documents/${DOCUMENT_ID}/publication`,
      method: "DELETE",
    });
    expect(result).toEqual({ status: "success", data: null });
  });

  it("lists the account's published pages", async () => {
    const item = {
      documentId: DOCUMENT_ID,
      title: "Plan",
      token: TOKEN,
      publishedAt: PUBLICATION.publishedAt,
      updatedAt: PUBLICATION.updatedAt,
    };
    const fetchMock = stubFetch(200, { items: [item] });

    const result = await accountPublicationsListAction();

    expect(getRequest(fetchMock)).toMatchObject({
      url: "http://localhost:3001/account/publications",
      method: "GET",
    });
    expect(result).toEqual({ status: "success", data: { items: [item] } });
  });

  it("refuses a bad id without a request", async () => {
    const fetchMock = stubFetch(200, {});

    expect(await documentPublicationGetAction("nope")).toMatchObject({
      status: "error",
      reason: "invalid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps 403, 413, 422 and 429 to their reasons with the backend's message", async () => {
    for (const [status, reason] of [
      [403, "forbidden"],
      [413, "invalid"],
      [422, "invalid"],
      [429, "rate-limited"],
      [500, "error"],
    ] as const) {
      stubFetch(status, { message: `m${String(status)}` });

      expect(await documentPublicationPublishAction(DOCUMENT_ID)).toEqual({
        status: "error",
        reason,
        message: `m${String(status)}`,
      });
    }
  });

  it("a call that never reached the backend is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("fetch failed"))),
    );

    expect(await documentPublicationPublishAction(DOCUMENT_ID)).toMatchObject({
      status: "error",
      reason: "unreachable",
    });
  });

  it("an answer off the schema is the generic error", async () => {
    stubFetch(200, { publication: { token: "short" } });

    expect(await documentPublicationGetAction(DOCUMENT_ID)).toEqual({
      status: "error",
      reason: "error",
      message: GENERIC,
    });
  });

  it("a 401 redirects to /session-expired with the page of the call", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(documentPublicationGetAction(DOCUMENT_ID)).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=%2Fdocuments%2F${DOCUMENT_ID}`,
    );

    stubFetch(401, { message: "Authentication required" });

    await expect(accountPublicationsListAction()).rejects.toThrow(
      "NEXT_REDIRECT /session-expired?next=%2Fsettings",
    );
  });
});
