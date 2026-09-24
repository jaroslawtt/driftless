import { render, screen } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomePage } from "./home";
import { closeRejectedSession } from "~/libs/packages/session/session";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

const TOKEN = "raw-session-token";

const USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "ada@example.com",
  fullName: "Ada Lovelace",
};

const cookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};

const stubFetch = (response: () => Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response()));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("HomePage", () => {
  it("показывает пользователя из GET /auth/me и кнопку выхода", async () => {
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    render(await HomePage({}));

    expect(
      screen.getByRole("heading", { level: 1, name: "Welcome, Ada Lovelace" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Signed in as ada@example.com")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeVisible();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toMatch(/\/auth\/me$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it("без cookie уводит на sign-in, не спрашивая backend", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(HomePage({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Сессию отозвали на другом устройстве: cookie есть, backend отвечает 401.
  // Страница удалить cookie не может (Next запрещает менять cookie во время
  // рендера), поэтому она уводит на /session-expired, а тот удаляет cookie и
  // уводит на sign-in. Здесь проходится вся цепочка.
  it("с отозванной сессией: cookie удалена, redirect на sign-in", async () => {
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(HomePage({})).rejects.toThrow(
      "NEXT_REDIRECT /session-expired",
    );
    expect(cookieStore.delete).not.toHaveBeenCalled();

    await expect(closeRejectedSession()).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
    expect(cookieStore.delete).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "session", path: "/" }),
    );
  });

  it("ответ /auth/me не той формы — ошибка, а не пустая страница", async () => {
    stubFetch(() => Response.json({ user: { email: "ada@example.com" } }));

    await expect(HomePage({})).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });
});
