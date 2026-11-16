import { fireEvent, render, screen } from "@testing-library/react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpaceInvitePage } from "./space-invite";
import { spaceLinkJoinAction } from "~/packages/spaces/spaces";

vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));
vi.mock("next/navigation", () => ({
  // The real redirect() throws to stop rendering; the stub throws too.
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

// The shape generate() gives (43 base64url characters), deliberately plain.
const LINK_TOKEN = "space-link-token-".padEnd(43, "x");
const SPACE_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

// The Sec-Fetch-Site header the browser sent; null leaves it out.
const useFetchSite = (site: null | string): void => {
  vi.mocked(headers).mockResolvedValue(
    new Headers(
      site === null ? {} : { "sec-fetch-site": site },
    ) as unknown as Awaited<ReturnType<typeof headers>>,
  );
};

const page = async (): Promise<ReactNode> =>
  await SpaceInvitePage({ params: Promise.resolve({ token: LINK_TOKEN }) });

const getRedirectTarget = async (result: unknown): Promise<string> => {
  const error = await Promise.resolve(result).then(
    () => null,
    (thrown: unknown) => thrown,
  );

  expect(error).toBeInstanceOf(Error);

  return (error as Error).message.replace(/^NEXT_REDIRECT /, "");
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session"
      ? { name, value: "raw-session-token" }
      : undefined;
  });
  useFetchSite("same-origin");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("SpaceInvitePage", () => {
  it.each(["same-origin", "none"])(
    "Sec-Fetch-Site: %s — присоединяет сразу и уводит на экран места",
    async (site) => {
      useFetchSite(site);
      const fetchMock = stubFetch(200, { spaceId: SPACE_ID, access: "editor" });

      expect(await getRedirectTarget(page())).toBe(`/?space=${SPACE_ID}`);

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

      expect(url).toBe(`http://localhost:3001/space-links/${LINK_TOKEN}/join`);
      expect(init.method).toBe("POST");
    },
  );

  it.each(["cross-site", "same-site", null])(
    "Sec-Fetch-Site: %s — приглашение, backend не зовёт",
    async (site) => {
      useFetchSite(site);
      const fetchMock = stubFetch(200, { spaceId: SPACE_ID, access: "viewer" });

      render(await page());

      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "You've been invited to a space",
        }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Open space" })).toBeEnabled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    },
  );

  it("404 — «This link no longer works» с кнопкой к документам", async () => {
    stubFetch(404, { message: "Share link not found" });

    render(await page());

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "This link no longer works",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to your documents" }),
    ).toHaveAttribute("href", "/");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("401 — на /session-expired с этой ссылкой в next", async () => {
    stubFetch(401, { message: "Authentication required" });

    expect(await getRedirectTarget(page())).toBe(
      `/session-expired?next=%2Fspace-invite%2F${LINK_TOKEN}`,
    );
  });

  it("другая ошибка уходит в error.tsx", async () => {
    stubFetch(500, { message: "Boom" });

    await expect(page()).rejects.toThrow("Boom");
  });

  it("приглашение: «Open space» на мёртвой ссылке — «This link no longer works»", async () => {
    useFetchSite("cross-site");
    const fetchMock = stubFetch(404, { message: "Share link not found" });

    render(await page());
    fireEvent.click(screen.getByRole("button", { name: "Open space" }));

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "This link no longer works",
      }),
    ).toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`http://localhost:3001/space-links/${LINK_TOKEN}/join`);
    expect(init.method).toBe("POST");
  });

  it("действие приглашения на живой ссылке уводит на экран места", async () => {
    stubFetch(200, { spaceId: SPACE_ID, access: "viewer" });

    expect(
      await getRedirectTarget(
        spaceLinkJoinAction(LINK_TOKEN, { status: "idle" }),
      ),
    ).toBe(`/?space=${SPACE_ID}`);
  });

  it("действие приглашения с токеном не той формы не зовёт backend", async () => {
    const fetchMock = stubFetch(200, { spaceId: SPACE_ID, access: "viewer" });

    expect(await spaceLinkJoinAction("short", { status: "idle" })).toEqual({
      status: "unavailable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
