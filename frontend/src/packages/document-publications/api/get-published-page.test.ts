import { cookies, headers } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPublishedPage } from "./get-published-page";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9";

const PAGE = {
  title: "Q4 planning",
  content: {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Q4 planning" }],
      },
    ],
  },
  publishedAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-21T09:30:00.000Z",
};

const stubFetch = (
  status: number,
  body: unknown,
  headersInit: Record<string, string> = {},
): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status, headers: headersInit })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

type FetchCall = [string, { headers?: Record<string, string> }];

beforeEach(() => {
  vi.mocked(headers).mockResolvedValue(
    new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }) as never,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("getPublishedPage", () => {
  it("reads the page with no Authorization and no cookie", async () => {
    const fetchMock = stubFetch(200, PAGE);
    const result = await getPublishedPage(TOKEN);

    expect(result).toEqual({ status: "found", page: expect.anything() });

    const [url, init] = fetchMock.mock.calls[0] as unknown as FetchCall;
    const sent = Object.keys(init.headers ?? {}).map((name) =>
      name.toLowerCase(),
    );

    expect(url).toMatch(new RegExp(`/published/${TOKEN}$`, "u"));
    expect(sent).toEqual(["x-driftless-client-address"]);
    expect(cookies).not.toHaveBeenCalled();
  });

  it("is not-found with no request for a token of the wrong shape", async () => {
    const fetchMock = stubFetch(200, PAGE);

    for (const token of ["", "short", `${TOKEN}x`, "../x"]) {
      expect(await getPublishedPage(token)).toEqual({ status: "not-found" });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not-found on the backend's 404", async () => {
    stubFetch(404, { message: "Page not found" });

    expect(await getPublishedPage(TOKEN)).toEqual({ status: "not-found" });
  });

  it("is rate-limited on the backend's 429", async () => {
    stubFetch(429, { message: "Too many" }, { "retry-after": "30" });

    expect(await getPublishedPage(TOKEN)).toEqual({ status: "rate-limited" });
  });

  it("throws on any other failure and on an answer off the schema", async () => {
    stubFetch(500, { message: "boom" });
    await expect(getPublishedPage(TOKEN)).rejects.toThrow();

    stubFetch(200, { ...PAGE, documentId: "x" });
    await expect(getPublishedPage(`${TOKEN.slice(0, 42)}A`)).rejects.toThrow();
  });
});
