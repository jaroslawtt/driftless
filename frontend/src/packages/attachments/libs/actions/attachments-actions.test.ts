import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachmentCopyAction } from "./attachment-copy.action";
import { attachmentDeleteAction } from "./attachment-delete.action";
import { attachmentsListAction } from "./attachments-list.action";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const ATTACHMENT_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const ATTACHMENT = {
  id: ATTACHMENT_ID,
  kind: "image",
  name: "a.png",
  size: 10,
  contentType: "image/png",
  width: 2,
  height: 2,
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

describe("attachment actions", () => {
  it("lists the document's attachments", async () => {
    const fetchMock = stubFetch(200, { items: [ATTACHMENT] });

    const result = await attachmentsListAction(DOCUMENT_ID);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3001/documents/${DOCUMENT_ID}/attachments`,
    );
    expect(result).toEqual({
      status: "success",
      data: { items: [ATTACHMENT] },
    });
  });

  it("copies an attachment into the document", async () => {
    const fetchMock = stubFetch(201, ATTACHMENT);

    const result = await attachmentCopyAction(DOCUMENT_ID, ATTACHMENT_ID);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(
      `http://localhost:3001/documents/${DOCUMENT_ID}/attachments/copy`,
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      sourceAttachmentId: ATTACHMENT_ID,
    });
    expect(result).toEqual({ status: "success", data: ATTACHMENT });
  });

  it("deletes an attachment", async () => {
    const fetchMock = stubFetch(204);

    const result = await attachmentDeleteAction(DOCUMENT_ID, ATTACHMENT_ID);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://localhost:3001/documents/${DOCUMENT_ID}/attachments/${ATTACHMENT_ID}`,
    );
    expect(result).toEqual({ status: "success", data: null });
  });

  it("refuses bad ids without a request", async () => {
    const fetchMock = stubFetch(200, {});

    expect(await attachmentsListAction("nope")).toMatchObject({
      status: "error",
      reason: "invalid",
    });
    expect(await attachmentDeleteAction(DOCUMENT_ID, "../x")).toMatchObject({
      reason: "invalid",
    });
    expect(await attachmentCopyAction(DOCUMENT_ID, "x")).toMatchObject({
      reason: "invalid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps refusals to reasons and keeps a code", async () => {
    stubFetch(409, { code: "document-limit", message: "Full" });

    expect(await attachmentCopyAction(DOCUMENT_ID, ATTACHMENT_ID)).toEqual({
      status: "error",
      reason: "refused",
      code: "document-limit",
      message: "Full",
    });

    stubFetch(403, { message: "No" });

    expect(
      await attachmentDeleteAction(DOCUMENT_ID, ATTACHMENT_ID),
    ).toMatchObject({ reason: "forbidden" });

    stubFetch(404, { message: "No" });

    expect(await attachmentsListAction(DOCUMENT_ID)).toMatchObject({
      reason: "not-found",
    });
  });

  it("is unreachable when the backend is not reached, and rejects a wrong answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("down"))),
    );

    expect(await attachmentsListAction(DOCUMENT_ID)).toMatchObject({
      reason: "unreachable",
    });

    stubFetch(200, { items: [{ id: 1 }] });

    expect(await attachmentsListAction(DOCUMENT_ID)).toMatchObject({
      reason: "error",
    });
  });

  it("redirects a rejected session like the other actions", async () => {
    stubFetch(401, { message: "Authentication required" });

    await expect(attachmentsListAction(DOCUMENT_ID)).rejects.toThrow(
      `NEXT_REDIRECT /session-expired?next=%2Fdocuments%2F${DOCUMENT_ID}`,
    );
  });
});
