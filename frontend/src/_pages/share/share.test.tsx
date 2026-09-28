import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SharePage } from "./share";
import { SignInPage } from "~/_pages/(auth)/sign-in/sign-in";
import { closeRejectedSession } from "~/libs/packages/session/session";
import { userSignInAction } from "~/packages/users/users";

const replace = vi.fn();

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  // The real redirect() throws to stop rendering; the stub throws too.
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));
vi.mock("~/packages/users/users", () => ({ userSignInAction: vi.fn() }));

const SESSION_TOKEN = "raw-session-token";
const LINK_TOKEN = "share-link-token";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const cookieStore = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

const stubFetch = (status: number, body: unknown): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(Response.json(body, { status })),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const renderSharePage = async (token = LINK_TOKEN): Promise<void> => {
  render(await SharePage({ params: Promise.resolve({ token }) }));
};

// The URL the page redirected to: the stubbed redirect() throws with it.
const getRedirectTarget = async (page: unknown): Promise<string> => {
  const error = await Promise.resolve(page).then(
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
    return name === "session" ? { name, value: SESSION_TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("SharePage", () => {
  it("открывает ссылку на backend и уводит в документ", async () => {
    const fetchMock = stubFetch(200, {
      documentId: DOCUMENT_ID,
      access: "editor",
    });

    expect(
      await getRedirectTarget(
        SharePage({ params: Promise.resolve({ token: LINK_TOKEN }) }),
      ),
    ).toBe(`/documents/${DOCUMENT_ID}`);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe(`http://localhost:3001/share-links/${LINK_TOKEN}/join`);
    expect(init.method).toBe("POST");
  });

  it("404 — «This link no longer works» с кнопкой к документам", async () => {
    stubFetch(404, { message: "Share link not found" });

    await renderSharePage();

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

    expect(
      await getRedirectTarget(
        SharePage({ params: Promise.resolve({ token: LINK_TOKEN }) }),
      ),
    ).toBe(`/session-expired?next=%2Fshare%2F${LINK_TOKEN}`);
  });

  it("другая ошибка уходит в error.tsx", async () => {
    stubFetch(500, { message: "Boom" });

    await expect(
      SharePage({ params: Promise.resolve({ token: LINK_TOKEN }) }),
    ).rejects.toThrow("Boom");
  });

  // Весь путь протухшей cookie: страница ссылки → /session-expired, который
  // удаляет cookie → вход → обратно на ту же ссылку.
  it("протухшая cookie: после входа — обратно на /share/<token>", async () => {
    stubFetch(401, { message: "Authentication required" });

    const sessionExpired = await getRedirectTarget(
      SharePage({ params: Promise.resolve({ token: LINK_TOKEN }) }),
    );
    const signIn = await getRedirectTarget(
      closeRejectedSession(
        new Request(`http://localhost:3000${sessionExpired}`),
      ),
    );

    expect(cookieStore.delete).toHaveBeenCalledOnce();

    const signInUrl = new URL(signIn, "http://localhost:3000");

    expect(signInUrl.pathname).toBe("/sign-in");

    vi.mocked(userSignInAction).mockResolvedValue({
      status: "success",
      data: { message: "Signed in successfully", email: "ada@example.com" },
    });
    render(
      await SignInPage({
        searchParams: Promise.resolve(
          Object.fromEntries(signInUrl.searchParams),
        ),
      }),
    );
    fireEvent.input(screen.getByLabelText("Email"), {
      target: { value: "ada@example.com" },
    });
    fireEvent.input(screen.getByLabelText("Password"), {
      target: { value: "lovelace1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(`/share/${LINK_TOKEN}`);
    });
  });
});
