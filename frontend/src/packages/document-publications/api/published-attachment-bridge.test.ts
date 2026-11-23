// @vitest-environment node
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
import { getPublishedAttachmentResponse } from "./published-attachment-bridge";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

const TOKEN = "Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9"; // 43 characters
const ATTACHMENT_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const quoted = (value: string): string => `"${value}"`;

type Seen = {
  url: string | undefined;
  headers: IncomingHttpHeaders;
  closedEarly: boolean;
};

let server: Server;
let baseUrl = "";
let seen: Seen[] = [];
let handler: (
  request: IncomingMessage,
  response: ServerResponse,
  entry: Seen,
) => void;

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

beforeAll(async () => {
  server = createServer((request, response) => {
    const entry: Seen = {
      url: request.url,
      headers: request.headers,
      closedEarly: false,
    };

    seen.push(entry);
    response.on("close", () => {
      if (!response.writableFinished) {
        entry.closedEarly = true;
      }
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
  process.env["API_BASE_URL"] = baseUrl;
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: "raw-token" } : undefined;
  });
  handler = (_request, response) => {
    response.statusCode = 200;
    response.setHeader("content-type", "image/png");
    response.setHeader("content-length", "4");
    response.setHeader("etag", quoted("abc"));
    response.setHeader("cache-control", "private, no-cache");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader(
      "content-security-policy",
      "default-src 'none'; sandbox; frame-ancestors 'none'",
    );
    response.setHeader("content-disposition", "inline; filename*=UTF-8''a.png");
    response.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader("set-cookie", "leak=1");
    response.setHeader("x-powered-by", "backend");
    response.end(Buffer.from([1, 2, 3, 4]));
  };
});

afterEach(() => {
  delete process.env["API_BASE_URL"];
  vi.clearAllMocks();
});

const makeRequest = (
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Request => {
  return new Request(
    `http://app.test/api/published/${TOKEN}/attachments/${ATTACHMENT_ID}`,
    { headers, ...(signal === undefined ? {} : { signal }) },
  );
};

describe("getPublishedAttachmentResponse", () => {
  it("streams the picture from the guest route with no session", async () => {
    const response = await getPublishedAttachmentResponse(
      makeRequest({
        cookie: "session=raw-token; other=1",
        authorization: "Bearer from-the-browser",
        "user-agent": "browser",
        "x-forwarded-for": "203.0.113.7, 10.0.0.1",
        "if-none-match": quoted("old"),
      }),
      TOKEN,
      ATTACHMENT_ID,
    );

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe(
      `/published/${TOKEN}/attachments/${ATTACHMENT_ID}`,
    );
    expect(seen[0]?.headers["authorization"]).toBeUndefined();
    expect(seen[0]?.headers["cookie"]).toBeUndefined();
    expect(seen[0]?.headers["user-agent"]).not.toBe("browser");
    expect(seen[0]?.headers["x-driftless-client-address"]).toBe("203.0.113.7");
    expect(seen[0]?.headers["if-none-match"]).toBe(quoted("old"));
    expect(cookieStore.get).not.toHaveBeenCalled();
  });

  it("returns only the listed headers", async () => {
    const response = await getPublishedAttachmentResponse(
      makeRequest(),
      TOKEN,
      ATTACHMENT_ID,
    );
    const names = [...response.headers.keys()].sort();

    expect(names).toEqual([
      "cache-control",
      "content-disposition",
      "content-length",
      "content-security-policy",
      "content-type",
      "etag",
      "x-content-type-options",
      "x-robots-tag",
    ]);
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    );
  });

  it("passes a 304 on with no body", async () => {
    handler = (_request, response) => {
      response.statusCode = 304;
      response.setHeader("etag", quoted("abc"));
      response.end();
    };

    const response = await getPublishedAttachmentResponse(
      makeRequest({ "if-none-match": quoted("abc") }),
      TOKEN,
      ATTACHMENT_ID,
    );

    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(quoted("abc"));
    expect(await response.text()).toBe("");
  });

  it("answers 404 with no request for a token or an id of the wrong shape", async () => {
    for (const [token, id] of [
      ["short", ATTACHMENT_ID],
      [`${TOKEN}x`, ATTACHMENT_ID],
      [TOKEN.replace(/.$/u, "+"), ATTACHMENT_ID],
      [TOKEN, "not-a-uuid"],
      [TOKEN, `${ATTACHMENT_ID}/../x`],
    ] as const) {
      const response = await getPublishedAttachmentResponse(
        makeRequest(),
        token,
        id,
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: "Page not found" });
    }

    expect(seen).toHaveLength(0);
  });

  it("passes the backend's 404 and 429 on, with Retry-After", async () => {
    handler = (_request, response) => {
      response.statusCode = 404;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ message: "Page not found" }));
    };

    const notFound = await getPublishedAttachmentResponse(
      makeRequest(),
      TOKEN,
      ATTACHMENT_ID,
    );

    expect(notFound.status).toBe(404);

    handler = (_request, response) => {
      response.statusCode = 429;
      response.setHeader("content-type", "application/json");
      response.setHeader("retry-after", "12");
      response.end(JSON.stringify({ message: "Too many requests" }));
    };

    const limited = await getPublishedAttachmentResponse(
      makeRequest(),
      TOKEN,
      ATTACHMENT_ID,
    );

    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("12");
  });

  it("turns any other backend answer into a 502 with a fixed text", async () => {
    handler = (_request, response) => {
      response.statusCode = 500;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ message: "secret detail" }));
    };

    const response = await getPublishedAttachmentResponse(
      makeRequest(),
      TOKEN,
      ATTACHMENT_ID,
    );

    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });

  it("aborts the backend request when the client leaves", async () => {
    handler = (_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "image/png");
      response.write(Buffer.alloc(1024));
    };

    const controller = new AbortController();
    const pending = getPublishedAttachmentResponse(
      makeRequest({}, controller.signal),
      TOKEN,
      ATTACHMENT_ID,
    );
    const response = await pending;

    controller.abort();
    await response.body?.cancel().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(seen[0]?.closedEarly).toBe(true);
  });

  it("writes nothing to the console, so the token reaches no log", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => {
      return undefined;
    });

    handler = (_request, response) => {
      response.statusCode = 500;
      response.end("{}");
    };
    await getPublishedAttachmentResponse(makeRequest(), TOKEN, ATTACHMENT_ID);

    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
