import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startDocumentExport } from "./start-document-export.helper";

const ID = "7f1c2a40-64c2-4f43-9a54-3a2d7c1f2b90";

const jsonResponse = (body: unknown, status: number): Response => {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
};

describe("startDocumentExport", () => {
  const fetchMock = vi.fn<typeof fetch>();
  let clicked: HTMLAnchorElement[];

  beforeEach(() => {
    clicked = [];
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("asks with preflight=1 first and then clicks a download link without it", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const result = await startDocumentExport(ID, "markdown");

    expect(result).toEqual({ status: "started" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/documents/${ID}/export?format=markdown&preflight=1`,
    );
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.getAttribute("href")).toBe(
      `/api/documents/${ID}/export?format=markdown`,
    );
    expect(clicked[0]?.hasAttribute("download")).toBe(true);
  });

  it("removes the link from the page after the click", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await startDocumentExport(ID, "html");

    expect(document.querySelector("a[download]")).toBeNull();
  });

  it.each([
    [
      409,
      "The document is in Trash. Restore it first, or export all documents.",
    ],
    [429, "Too many exports. Try again shortly."],
    [404, "Document not found"],
  ])("a %i is its reason and no download", async (status, message) => {
    fetchMock.mockResolvedValue(jsonResponse({ message }, status));

    const result = await startDocumentExport(ID, "html");

    expect(result).toEqual({ status: "error", message });
    expect(clicked).toHaveLength(0);
  });

  it("a 401 says the session has ended", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ status: "unauthorized" }, 401));

    const result = await startDocumentExport(ID, "html");

    expect(result).toEqual({
      status: "error",
      message: "Your session has ended. Sign in again.",
    });
    expect(clicked).toHaveLength(0);
  });

  it("an answer that is not JSON gets a fixed text", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502 }));

    const result = await startDocumentExport(ID, "html");

    expect(result).toEqual({
      status: "error",
      message: "The document couldn't be exported. Try again.",
    });
  });

  it("a call that never reached the server says so", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const result = await startDocumentExport(ID, "html");

    expect(result).toEqual({
      status: "error",
      message: "Couldn't reach the server. Try again.",
    });
    expect(clicked).toHaveLength(0);
  });
});
