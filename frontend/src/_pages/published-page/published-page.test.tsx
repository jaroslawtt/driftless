import { cookies, headers } from "next/headers";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  generatePublishedMetadata,
  PublishedNotFoundPage,
  PublishedPage,
} from "./published-page";
import * as api from "~/libs/packages/api/api";
import * as session from "~/libs/packages/session/session";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9";
const IMAGE_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const FILE_ID = "7a9d1e44-2b6c-4f10-8e3a-5c9b0d2f6a18";

// What the surroundings know and the page must never show.
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const OWNER_ID = "d4c3b2a1-9f8e-4d7c-8b6a-5e4d3c2b1a09";
const OWNER_EMAIL = "ada.owner@example.com";
const OWNER_NAME = "Ada Owner";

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
      { type: "paragraph", content: [{ type: "text", text: "Body text." }] },
      { type: "image", attrs: { attachmentId: IMAGE_ID, alt: "A chart" } },
      {
        type: "file",
        attrs: { attachmentId: FILE_ID, name: "report.pdf", size: 2048 },
      },
    ],
  },
  publishedAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-21T09:30:00.000Z",
};

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const render = async (token = TOKEN): Promise<string> => {
  const element = await PublishedPage({ params: Promise.resolve({ token }) });

  return renderToStaticMarkup(element);
};

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const signIn = (isSignedIn: boolean): void => {
  cookieStore.get.mockImplementation((name: string) => {
    return isSignedIn && name === "session"
      ? { name, value: "raw-session-token" }
      : undefined;
  });
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  vi.mocked(headers).mockResolvedValue(
    new Headers({ "x-forwarded-for": "203.0.113.7" }) as never,
  );
  signIn(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("PublishedPage", () => {
  it("draws the snapshot with its picture on the guest bridge and its dates", async () => {
    stubFetch(200, PAGE);

    const html = await render();

    expect(html).toContain("Q4 planning");
    expect(html).toContain("Body text.");
    expect(html).toContain(
      `src="/api/published/${TOKEN}/attachments/${IMAGE_ID}"`,
    );
    expect(html).toContain("Published 20 Nov");
    expect(html).toContain("Updated 21 Nov");
  });

  it("says nothing of an update that never happened", async () => {
    stubFetch(200, { ...PAGE, updatedAt: PAGE.publishedAt });

    const html = await render();

    expect(html).toContain("Published 20 Nov");
    expect(html).not.toContain("Updated");
  });

  it("holds no id of the document, no owner and no link into the app", async () => {
    stubFetch(200, PAGE);
    signIn(true);

    const html = await render();

    for (const secret of [
      DOCUMENT_ID,
      OWNER_ID,
      OWNER_EMAIL,
      OWNER_NAME,
      "/documents/",
      "/api/documents/",
      "Open in editor",
      "Published by",
    ]) {
      expect(html).not.toContain(secret);
    }
  });

  it("draws a file as a name and a size with no link", async () => {
    stubFetch(200, PAGE);

    const html = await render();

    expect(html).toContain("report.pdf");
    expect(html).toContain("2.0 KB");
    expect(html).toContain(
      "Download isn&#x27;t available on the published page",
    );
    expect(html).not.toContain("<a ");
    expect(html).not.toContain(`/attachments/${FILE_ID}`);
  });

  it("reads the backend with no session, and a guest and a signed-in user get one HTML", async () => {
    const requestApi = vi.spyOn(api, "requestApi");
    const withSession = vi.spyOn(session, "requestApiWithSession");
    const fetchMock = stubFetch(200, PAGE);

    signIn(false);

    const guest = await render();

    signIn(true);

    const member = await render();

    expect(member).toBe(guest);
    expect(requestApi).toHaveBeenCalled();
    expect(withSession).not.toHaveBeenCalled();
    expect(cookieStore.get).not.toHaveBeenCalledWith("session");

    for (const call of fetchMock.mock.calls as unknown as [
      string,
      { headers?: Record<string, string> },
    ][]) {
      const names = Object.keys(call[1].headers ?? {}).map((name) => {
        return name.toLowerCase();
      });

      expect(names).not.toContain("authorization");
      expect(names).not.toContain("cookie");
    }
  });

  it("is the page's 404 for the backend's no and for a token of the wrong shape", async () => {
    const fetchMock = stubFetch(404, { message: "Page not found" });

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render("short")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("has the 404 page's words", () => {
    const html = renderToStaticMarkup(<PublishedNotFoundPage />);

    expect(html).toContain("This page isn’t available");
    expect(html).toContain(
      "The link may be wrong, or the page is no longer published.",
    );
  });

  it("answers a 429 with a message and no snapshot", async () => {
    stubFetch(429, { message: "Too many attempts" });

    const html = await render();

    expect(html).toContain("Too many requests. Try again in a minute.");
    expect(html).not.toContain("Q4 planning");
  });

  it("lets any other failure reach the error page", async () => {
    stubFetch(500, { message: "boom" });

    await expect(render()).rejects.toThrow();
  });
});

describe("generatePublishedMetadata", () => {
  it("titles the tab with the snapshot, tells robots to stay away and names nothing else", async () => {
    stubFetch(200, PAGE);

    const metadata = await generatePublishedMetadata({
      params: Promise.resolve({ token: TOKEN }),
    });

    expect(metadata.title).toBe("Q4 planning");
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.description).toBeNull();
    expect(metadata.openGraph).toBeUndefined();
  });
});
