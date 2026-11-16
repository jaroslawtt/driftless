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
  getAttachmentResponse,
  postAttachmentResponse,
} from "./attachments-bridge";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const ATTACHMENT_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
// An entity tag is quoted; built by a helper so that no string literal needs
// escaped quotes (prettier and the quotes rule disagree about those).
const quoted = (value: string): string => `"${value}"`;

const MIB = 1024 * 1024;
const CHUNK = 64 * 1024;

type Seen = {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  bytes: number;
  sha256: string;
  closedEarly: boolean;
  maxLagBytes: number;
};

let server: Server;
let baseUrl = "";
let seen: Seen[] = [];
let produced = 0;
let handler: (
  request: IncomingMessage,
  response: ServerResponse,
  entry: Seen,
) => void;

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeAll(async () => {
  server = createServer((request, response) => {
    const hash = createHash("sha256");
    const entry: Seen = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      bytes: 0,
      sha256: "",
      closedEarly: false,
      maxLagBytes: 0,
    };

    seen.push(entry);
    response.on("close", () => {
      if (!response.writableFinished) {
        entry.closedEarly = true;
      }
    });
    request.on("data", (chunk: Buffer) => {
      entry.bytes += chunk.length;
      hash.update(chunk);
      entry.maxLagBytes = Math.max(entry.maxLagBytes, produced - entry.bytes);
    });
    request.on("end", () => {
      entry.sha256 = hash.digest("hex");
    });
    request.on("aborted", () => {
      entry.closedEarly = true;
    });
    handler(request, response, entry);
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
  handler = (request, response) => {
    request.on("end", () => {
      response.statusCode = 201;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ ok: true }));
    });
    request.resume();
  };
});

afterEach(() => {
  delete process.env["API_BASE_URL"];
  vi.clearAllMocks();
});

const chunkAt = (index: number): Uint8Array => {
  const chunk = new Uint8Array(CHUNK);

  for (let i = 0; i < CHUNK; i += 1) {
    chunk[i] = (index * 31 + i) % 251;
  }

  return chunk;
};

// A body produced on demand, so a bridge that buffers it all shows as a lag.
const makeStream = (totalBytes: number): ReadableStream<Uint8Array> => {
  let index = 0;

  return new ReadableStream<Uint8Array>({
    pull: (controller) => {
      if (index * CHUNK >= totalBytes) {
        controller.close();

        return;
      }

      const chunk = chunkAt(index);

      index += 1;
      produced += chunk.length;
      controller.enqueue(chunk);
    },
  });
};

const getExpectedSha = (totalBytes: number): string => {
  const hash = createHash("sha256");

  for (let index = 0; index * CHUNK < totalBytes; index += 1) {
    hash.update(chunkAt(index));
  }

  return hash.digest("hex");
};

const makeUpload = (
  body: ReadableStream<Uint8Array> | null,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Request => {
  return new Request(
    `http://app.test/api/documents/${DOCUMENT_ID}/attachments`,
    {
      method: "POST",
      body,
      headers,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...({ duplex: "half" } as any),
      ...(signal === undefined ? {} : { signal }),
    },
  );
};

describe("postAttachmentResponse", () => {
  it("streams 25 MiB to the backend whole, without holding it", async () => {
    const total = 25 * MIB;
    const request = makeUpload(makeStream(total), {
      "content-length": String(total),
      "x-attachment-name": "big%20file.bin",
      cookie: "session=raw-token; other=1",
      authorization: "Bearer from-the-browser",
      "x-evil": "1",
      "content-type": "application/octet-stream",
    });

    const response = await postAttachmentResponse(request, DOCUMENT_ID);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    expect(seen).toHaveLength(1);

    const [entry] = seen;

    expect(entry?.url).toBe(`/documents/${DOCUMENT_ID}/attachments`);
    expect(entry?.method).toBe("POST");
    expect(entry?.bytes).toBe(total);
    expect(entry?.sha256).toBe(getExpectedSha(total));
    // The body is passed on as it is produced: the producer never runs far
    // ahead of the backend (a buffering bridge would hold all 25 MiB).
    expect(entry?.maxLagBytes).toBeLessThan(12 * MIB);
    expect(entry?.headers["authorization"]).toBe("Bearer raw-token");
    expect(entry?.headers["content-length"]).toBe(String(total));
    expect(entry?.headers["x-attachment-name"]).toBe("big%20file.bin");
    expect(entry?.headers["cookie"]).toBeUndefined();
    expect(entry?.headers["x-evil"]).toBeUndefined();
    expect(entry?.headers["content-type"]).toBeUndefined();
  }, 60_000);

  it("answers 401 with no redirect, no backend call and the cookie kept, without a session", async () => {
    cookieStore.get.mockReturnValue(undefined);

    const response = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(seen).toHaveLength(0);
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("answers its own 401 when the backend rejects the session, and keeps the cookie", async () => {
    handler = (request, response) => {
      request.resume();
      response.statusCode = 401;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ message: "Authentication required" }));
    };

    const response = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toEqual({ status: "unauthorized" });
    expect(cookieStore.delete).not.toHaveBeenCalled();
  });

  it("refuses a document id that is no UUID before any request", async () => {
    const response = await postAttachmentResponse(
      makeUpload(null, {}),
      "not-a-uuid",
    );

    expect(response.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("passes the backend's coded refusals and a 429's Retry-After on", async () => {
    handler = (request, response) => {
      request.resume();
      response.statusCode = 413;
      response.setHeader("content-type", "application/json");
      response.setHeader("retry-after", "2");
      response.end(
        JSON.stringify({ code: "file-too-large", message: "Too big" }),
      );
    };

    const refused = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );

    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({
      code: "file-too-large",
      message: "Too big",
    });

    handler = (request, response) => {
      request.resume();
      response.statusCode = 429;
      response.setHeader("retry-after", "2");
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ message: "Slow down" }));
    };

    const limited = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("2");
  });

  it("turns a backend failure into a 502 that names no address", async () => {
    handler = (request, response) => {
      request.resume();
      response.statusCode = 500;
      response.end("stack trace at 127.0.0.1");
    };

    const response = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );
    const text = await response.text();

    expect(response.status).toBe(502);
    expect(text).not.toContain("127.0.0.1");
    expect(text).not.toContain(baseUrl);
  });

  it("answers 502 when the backend cannot be reached", async () => {
    process.env["API_BASE_URL"] = "http://127.0.0.1:1";

    const response = await postAttachmentResponse(
      makeUpload(makeStream(CHUNK), { "content-length": String(CHUNK) }),
      DOCUMENT_ID,
    );

    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("127.0.0.1");
  });

  it("cancels the backend request when the client goes away", async () => {
    const controller = new AbortController();
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: async (stream) => {
        sent += 1;
        stream.enqueue(chunkAt(sent));
        // Slow, endless: only an abort ends it.
        await new Promise((resolve) => setTimeout(resolve, 20));
      },
    });
    const pending = postAttachmentResponse(
      makeUpload(
        body,
        { "content-length": String(100 * MIB) },
        controller.signal,
      ),
      DOCUMENT_ID,
    );

    await vi.waitFor(() => {
      expect(seen[0]?.bytes ?? 0).toBeGreaterThan(CHUNK);
    });
    controller.abort();
    await pending;
    await vi.waitFor(() => {
      expect(seen[0]?.closedEarly).toBe(true);
    });
  });
});

describe("getAttachmentResponse", () => {
  const getRequest = (headers: Record<string, string> = {}): Request => {
    return new Request(
      `http://app.test/api/documents/${DOCUMENT_ID}/attachments/${ATTACHMENT_ID}`,
      { headers },
    );
  };

  it("streams the file with the backend's security headers unchanged", async () => {
    const total = 25 * MIB;

    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "image/png");
      response.setHeader("content-length", String(total));
      response.setHeader(
        "content-disposition",
        "inline; filename*=UTF-8''a.png",
      );
      response.setHeader("x-content-type-options", "nosniff");
      response.setHeader(
        "content-security-policy",
        "default-src 'none'; sandbox",
      );
      response.setHeader("cache-control", "private, no-cache");
      response.setHeader("etag", quoted("abc"));
      response.setHeader("set-cookie", "leak=1");
      response.setHeader("x-backend-secret", "10.0.0.1");
      let index = 0;
      const write = (): void => {
        while (index * CHUNK < total) {
          const ok = response.write(chunkAt(index));

          index += 1;

          if (!ok) {
            response.once("drain", write);

            return;
          }
        }

        response.end();
      };

      write();
    };

    const response = await getAttachmentResponse(
      getRequest({
        "if-none-match": quoted("old"),
        cookie: "session=raw-token",
        "x-evil": "1",
      }),
      DOCUMENT_ID,
      ATTACHMENT_ID,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-length")).toBe(String(total));
    expect(response.headers.get("content-disposition")).toBe(
      "inline; filename*=UTF-8''a.png",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("etag")).toBe(quoted("abc"));
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-backend-secret")).toBeNull();

    const hash = createHash("sha256");
    let bytes = 0;

    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      bytes += chunk.length;
      hash.update(chunk);
    }

    expect(bytes).toBe(total);
    expect(hash.digest("hex")).toBe(getExpectedSha(total));
    expect(seen[0]?.url).toBe(
      `/documents/${DOCUMENT_ID}/attachments/${ATTACHMENT_ID}`,
    );
    expect(seen[0]?.headers["authorization"]).toBe("Bearer raw-token");
    expect(seen[0]?.headers["if-none-match"]).toBe(quoted("old"));
    expect(seen[0]?.headers["cookie"]).toBeUndefined();
    expect(seen[0]?.headers["x-evil"]).toBeUndefined();
  }, 60_000);

  it("passes a 304 on with its ETag and no body", async () => {
    handler = (_request, response) => {
      response.statusCode = 304;
      response.setHeader("etag", quoted("abc"));
      response.setHeader("cache-control", "private, no-cache");
      response.end();
    };

    const response = await getAttachmentResponse(
      getRequest({ "if-none-match": quoted("abc") }),
      DOCUMENT_ID,
      ATTACHMENT_ID,
    );

    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(quoted("abc"));
    expect(response.body).toBeNull();
    expect(seen[0]?.headers["if-none-match"]).toBe(quoted("abc"));
  });

  it("passes a 404 and a 403 on as they are", async () => {
    for (const status of [404, 403]) {
      handler = (_request, response) => {
        response.statusCode = status;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ message: "Nope" }));
      };

      const response = await getAttachmentResponse(
        getRequest(),
        DOCUMENT_ID,
        ATTACHMENT_ID,
      );

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ message: "Nope" });
    }
  });

  it("answers 401 with no redirect without a session, and 404 for a bad id, with no request", async () => {
    cookieStore.get.mockReturnValue(undefined);

    const unauthorized = await getAttachmentResponse(
      getRequest(),
      DOCUMENT_ID,
      ATTACHMENT_ID,
    );
    const invalid = await getAttachmentResponse(
      getRequest(),
      DOCUMENT_ID,
      "../etc",
    );

    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("location")).toBeNull();
    expect(invalid.status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("cancels the backend response when the client stops reading", async () => {
    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/octet-stream");

      const timer = setInterval(() => {
        response.write(chunkAt(1));
      }, 10);

      response.on("close", () => {
        clearInterval(timer);
      });
    };

    const response = await getAttachmentResponse(
      getRequest(),
      DOCUMENT_ID,
      ATTACHMENT_ID,
    );
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();

    await reader.read();
    await reader.cancel();
    await vi.waitFor(() => {
      expect(seen[0]?.closedEarly).toBe(true);
    });
  });

  it("aborts the backend request when the client's request is aborted", async () => {
    const controller = new AbortController();

    handler = () => {
      // Never answers.
    };

    const pending = getAttachmentResponse(
      new Request("http://app.test/x", { signal: controller.signal }),
      DOCUMENT_ID,
      ATTACHMENT_ID,
    );

    await vi.waitFor(() => {
      expect(seen).toHaveLength(1);
    });
    controller.abort();

    const response = await pending;

    expect(response.status).toBe(499);
    await vi.waitFor(() => {
      expect(seen[0]?.closedEarly).toBe(true);
    });
  });
});
