// @vitest-environment node
import { createHash } from "node:crypto";
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { type AddressInfo } from "node:net";
import { cookies } from "next/headers";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  getDocumentExportResponse,
  getDocumentsExportResponse,
} from "./document-export-bridge";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

// Мост выгрузки документа (ADR-0025, решения 7, 8 и 16; тикет
// export-import/03): бэкенд — настоящий node:http.

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const MIB = 1024 * 1024;
const CHUNK = 64 * 1024;

type Seen = {
  headers: IncomingHttpHeaders;
  method: string | undefined;
  url: string | undefined;
};

let server: Server;
let baseUrl = "";
let seen: Seen[] = [];
let produced = 0;
let handler: (request: IncomingMessage, response: ServerResponse) => void;

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeAll(async () => {
  server = createServer((request, response) => {
    seen.push({
      headers: request.headers,
      method: request.method,
      url: request.url,
    });
    handler(request, response);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  seen = [];
  produced = 0;
  process.env["API_BASE_URL"] = baseUrl;
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: "raw-token" } : undefined;
  });
  handler = (_request, response) => {
    response.statusCode = 200;
    response.setHeader("content-type", "text/markdown; charset=utf-8");
    response.setHeader(
      "content-disposition",
      "attachment; filename*=UTF-8''Plan.md",
    );
    response.setHeader("cache-control", "private, no-store");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("etag", "must-not-pass");
    response.setHeader("x-internal", "must-not-pass");
    response.end("# Plan\n");
  };
});

afterEach(() => {
  delete process.env["API_BASE_URL"];
  vi.clearAllMocks();
});

const makeRequest = (
  query = "format=markdown",
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
  signal?: AbortSignal,
): Request => {
  return new Request(
    `http://app.test/api/documents/${DOCUMENT_ID}/export?${query}`,
    { headers, ...(signal === undefined ? {} : { signal }) },
  );
};

const chunkAt = (index: number): Uint8Array => {
  const chunk = new Uint8Array(CHUNK);

  for (let i = 0; i < CHUNK; i += 1) {
    chunk[i] = (index * 31 + i) % 251;
  }

  return chunk;
};

describe("getDocumentExportResponse", () => {
  it("passes the file and only the headers of a download on", async () => {
    const response = await getDocumentExportResponse(
      makeRequest("format=markdown", {
        "sec-fetch-site": "same-origin",
        cookie: "session=raw-token",
        authorization: "Bearer from-the-browser",
      }),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("# Plan\n");
    expect(response.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''Plan.md",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("etag")).toBeNull();
    expect(response.headers.get("x-internal")).toBeNull();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe("GET");
    expect(seen[0]?.url).toBe(
      `/documents/${DOCUMENT_ID}/export?format=markdown`,
    );
    expect(seen[0]?.headers["authorization"]).toBe("Bearer raw-token");
    expect(seen[0]?.headers["cookie"]).toBeUndefined();
  });

  it("accepts Sec-Fetch-Site none, a typed address", async () => {
    const response = await getDocumentExportResponse(
      makeRequest("format=html", { "sec-fetch-site": "none" }),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(200);
    expect(seen[0]?.url).toBe(`/documents/${DOCUMENT_ID}/export?format=html`);
  });

  it.each([
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site", { "sec-fetch-site": "same-site" }],
    ["no header", {}],
  ])("answers 403 with no backend request for %s", async (_name, headers) => {
    const response = await getDocumentExportResponse(
      makeRequest("format=markdown", headers),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      message: "This request can't be made from here.",
    });
    expect(seen).toHaveLength(0);
  });

  it("answers 401 first, with no redirect and the cookie kept, without a session", async () => {
    cookieStore.get.mockReturnValue(undefined);

    // Neither a cross-site request nor a malformed id changes the order.
    const response = await getDocumentExportResponse(
      makeRequest("format=markdown", { "sec-fetch-site": "cross-site" }),
      "not-a-uuid",
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(seen).toHaveLength(0);
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("answers its own 401 when the backend rejects the session", async () => {
    handler = (_request, response) => {
      response.statusCode = 401;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ message: "Authentication required" }));
    };

    const response = await getDocumentExportResponse(
      makeRequest(),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("answers 404 for an id that is no UUID, with no backend request", async () => {
    const response = await getDocumentExportResponse(
      makeRequest(),
      "not-a-uuid",
    );

    expect(response.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("passes the preflight query on and answers 204 with no body", async () => {
    handler = (_request, response) => {
      response.statusCode = 204;
      response.setHeader("cache-control", "private, no-store");
      response.end();
    };

    const response = await getDocumentExportResponse(
      makeRequest("format=html&preflight=1"),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(seen[0]?.url).toBe(
      `/documents/${DOCUMENT_ID}/export?format=html&preflight=1`,
    );
  });

  it.each([
    [404, { message: "Document not found" }],
    [409, { code: "document-in-trash", message: "The document is in Trash." }],
    [422, { message: "Invalid export query" }],
    [429, { message: "Too many exports. Try again shortly." }],
  ])("passes the backend's %i and its body on", async (status, body) => {
    handler = (_request, response) => {
      response.statusCode = status;
      response.setHeader("content-type", "application/json");

      if (status === 429) {
        response.setHeader("retry-after", "1");
      }

      response.end(JSON.stringify(body));
    };

    const response = await getDocumentExportResponse(
      makeRequest("format=markdown&preflight=1"),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);

    if (status === 429) {
      expect(response.headers.get("retry-after")).toBe("1");
    }
  });

  it("turns any other backend answer into a 502 that names no address", async () => {
    handler = (_request, response) => {
      response.statusCode = 500;
      response.end("stack trace at 127.0.0.1");
    };

    const response = await getDocumentExportResponse(
      makeRequest(),
      DOCUMENT_ID,
    );
    const text = await response.text();

    expect(response.status).toBe(502);
    expect(text).not.toContain("127.0.0.1");
  });

  it("streams a large body without holding it", async () => {
    const total = 20 * MIB;
    let sent = 0;
    let maxLag = 0;

    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/zip");

      const write = (): void => {
        while (sent < total) {
          const chunk = chunkAt(sent / CHUNK);

          sent += CHUNK;
          produced += CHUNK;

          if (!response.write(chunk)) {
            response.once("drain", write);

            return;
          }
        }

        response.end();
      };

      write();
    };

    const response = await getDocumentExportResponse(
      makeRequest(),
      DOCUMENT_ID,
    );
    const reader = response.body?.getReader();
    const hash = createHash("sha256");
    let received = 0;

    for (;;) {
      const { done, value } = (await reader?.read()) ?? { done: true };

      if (done || value === undefined) {
        break;
      }

      received += value.length;
      hash.update(value);
      maxLag = Math.max(maxLag, produced - received);
    }

    const expected = createHash("sha256");

    for (let index = 0; index * CHUNK < total; index += 1) {
      expected.update(chunkAt(index));
    }

    expect(received).toBe(total);
    expect(hash.digest("hex")).toBe(expected.digest("hex"));
    // Backpressure reaches the backend: the producer never runs a whole file
    // ahead of the reader.
    expect(maxLag).toBeLessThan(12 * MIB);
  }, 60_000);

  it("cancels the backend request when the client leaves", async () => {
    const controller = new AbortController();
    let isClosedEarly = false;

    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/zip");
      response.on("close", () => {
        isClosedEarly = !response.writableFinished;
      });
      response.write(chunkAt(0));
    };

    const response = await getDocumentExportResponse(
      makeRequest(
        "format=markdown",
        { "sec-fetch-site": "same-origin" },
        controller.signal,
      ),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(200);
    controller.abort();
    await response.body?.cancel().catch(() => undefined);
    await vi.waitFor(() => {
      expect(isClosedEarly).toBe(true);
    });
  });
});

// Мост выгрузки набора (ticket export-import/04): тот же файловый мост,
// запрос идёт на /documents/export с тем же query.
const makeSetRequest = (
  query = "scope=account&format=markdown",
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
  signal?: AbortSignal,
): Request => {
  return new Request(`http://app.test/api/documents/export?${query}`, {
    headers,
    ...(signal === undefined ? {} : { signal }),
  });
};

describe("getDocumentsExportResponse", () => {
  it("passes the query on as it is and the file back", async () => {
    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/zip");
      response.setHeader(
        "content-disposition",
        "attachment; filename*=UTF-8''Team.zip",
      );
      response.setHeader("x-internal", "must-not-pass");
      response.end("zip");
    };

    const query = `scope=selection&format=html&ids=${DOCUMENT_ID},${DOCUMENT_ID.replace("0b8f", "1b8f")}`;
    const response = await getDocumentsExportResponse(makeSetRequest(query));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("zip");
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("x-internal")).toBeNull();
    expect(seen[0]?.url).toBe(`/documents/export?${query}`);
    expect(seen[0]?.headers["authorization"]).toBe("Bearer raw-token");
  });

  it.each([
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site", { "sec-fetch-site": "same-site" }],
    ["no header", {}],
  ])("answers 403 for %s with no backend request", async (_name, headers) => {
    const response = await getDocumentsExportResponse(
      makeSetRequest("scope=account&format=markdown", headers),
    );

    expect(response.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it("answers 401 first, ahead of the 403, without a session", async () => {
    cookieStore.get.mockReturnValue(undefined);

    const response = await getDocumentsExportResponse(
      makeSetRequest("scope=account&format=markdown", {}),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(seen).toHaveLength(0);
  });

  it("answers the preflight's 204 with no body", async () => {
    handler = (_request, response) => {
      response.statusCode = 204;
      response.end();
    };

    const response = await getDocumentsExportResponse(
      makeSetRequest("scope=account&format=markdown&preflight=1"),
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  it.each([
    [
      409,
      { code: "export-in-progress", message: "Another export is running." },
    ],
    [429, { message: "Too many exports. Try again later." }],
    [503, { code: "export-busy", message: "Busy. Try again later." }],
  ])("passes %i with its body and Retry-After on", async (status, body) => {
    handler = (_request, response) => {
      response.statusCode = status;
      response.setHeader("content-type", "application/json");
      response.setHeader("retry-after", "30");
      response.end(JSON.stringify(body));
    };

    const response = await getDocumentsExportResponse(
      makeSetRequest("scope=account&format=markdown&preflight=1"),
    );

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
    expect(response.headers.get("retry-after")).toBe("30");
  });

  it("cancels the backend request when the client leaves", async () => {
    const controller = new AbortController();
    let isClosedEarly = false;

    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/zip");
      response.on("close", () => {
        isClosedEarly = !response.writableFinished;
      });
      response.write(chunkAt(0));
    };

    const response = await getDocumentsExportResponse(
      makeSetRequest(
        "scope=account&format=markdown",
        { "sec-fetch-site": "same-origin" },
        controller.signal,
      ),
    );

    expect(response.status).toBe(200);
    controller.abort();
    await response.body?.cancel().catch(() => undefined);
    await vi.waitFor(() => {
      expect(isClosedEarly).toBe(true);
    });
  });
});
