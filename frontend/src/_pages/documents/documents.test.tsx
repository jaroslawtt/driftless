import { fireEvent, render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "./documents";
import {
  PINNED_DOCUMENTS,
  RECENT_DOCUMENTS,
  SIDEBAR_NAV_ITEMS,
} from "./libs/constants/constants";
import { closeRejectedSession } from "~/libs/packages/session/session";
import { userSignOutAction } from "~/packages/users/users";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

// Действие выхода ходит в backend и удаляет cookie — здесь проверяется только,
// что меню пользователя его предлагает и форма его отправляет.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
}));

const TOKEN = "raw-session-token";

// Инициалы не совпадают ни с одним участником из статичных данных (YB, MK, AL,
// IV), иначе проверка подвала сайдбара нашла бы аватар из карточки.
const USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "grace@example.com",
  fullName: "Grace Brewster Hopper",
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

const renderSignedIn = async (): Promise<ReturnType<typeof vi.fn>> => {
  const fetchMock = stubFetch(() => Response.json({ user: USER }));

  render(await DocumentsPage({}));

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

describe("DocumentsPage", () => {
  it("рисует заголовок, три карточки Pinned и строки Recently edited", async () => {
    await renderSignedIn();

    expect(
      screen.getByRole("heading", { level: 1, name: "All documents" }),
    ).toBeVisible();
    expect(
      screen.getByText("12 documents · 3 people editing right now"),
    ).toBeVisible();

    const pinned = screen.getByRole("region", { name: "Pinned" });
    const cards = within(pinned).getAllByRole("article");

    expect(cards).toHaveLength(3);
    PINNED_DOCUMENTS.forEach((document, index) => {
      const card = cards[index];

      expect(card).toBeDefined();
      if (!card) {
        return;
      }

      expect(
        within(card).getByRole("heading", { level: 3, name: document.title }),
      ).toBeVisible();
      expect(within(card).getByText(document.excerpt)).toBeVisible();
      expect(within(card).getByText(document.editedLabel)).toBeVisible();
    });
    expect(
      within(
        within(pinned).getByRole("article", { name: "Weekly plan" }),
      ).getByText("2 editing"),
    ).toBeVisible();
    expect(
      within(
        within(pinned).getByRole("article", { name: "Interview questions" }),
      ).getByText("Shared"),
    ).toBeVisible();

    const recent = screen.getByRole("region", { name: "Recently edited" });
    const rows = within(recent).getAllByRole("listitem");

    expect(rows).toHaveLength(RECENT_DOCUMENTS.length);
    RECENT_DOCUMENTS.forEach((document, index) => {
      const row = rows[index];

      expect(row).toBeDefined();
      if (!row) {
        return;
      }

      expect(within(row).getByText(document.title)).toBeVisible();
      expect(within(row).getByText(document.activity)).toBeVisible();
      expect(within(row).getByText(document.editedLabel)).toBeVisible();
    });
  });

  it("сайдбар: навигация без раздела Spaces, All documents — текущая", async () => {
    await renderSignedIn();

    const nav = screen.getByRole("navigation", { name: "Documents" });
    const links = within(nav).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual(
      SIDEBAR_NAV_ITEMS.map((item) => `${item.label}${item.count ?? ""}`),
    );
    expect(
      within(nav).getByRole("link", { current: "page" }),
    ).toHaveTextContent("All documents");
    expect(
      within(nav).getByRole("link", { name: /^All documents/ }),
    ).toHaveAttribute("href", "/");

    // Разделы без экранов: ссылки без href, вне порядка табуляции.
    for (const name of [/^Shared with me/, /^Recent$/, /^Archive/]) {
      const link = within(nav).getByRole("link", { name });

      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).not.toHaveAttribute("href");
    }

    const activity = screen.getByRole("link", { name: "Activity" });

    expect(activity).toHaveAttribute("aria-disabled", "true");
    expect(activity).not.toHaveAttribute("href");

    expect(screen.queryByText("Spaces")).toBeNull();
    expect(screen.queryByText("Product")).toBeNull();
    expect(screen.queryByText("Research")).toBeNull();
    expect(screen.queryByText("Personal")).toBeNull();

    expect(
      screen.getByRole("button", { name: "New document" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search documents" })).toBe(
      screen.getByPlaceholderText("Search"),
    );
    expect(screen.getByRole("button", { name: "Grid view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "List view" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("подвал сайдбара: пользователь из GET /auth/me и выход из его меню", async () => {
    const fetchMock = await renderSignedIn();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toMatch(/\/auth\/me$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );

    const trigger = screen.getByRole("button", { name: "Grace H." });

    expect(within(trigger).getByText("GH")).toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: "Enter" });

    const menu = await screen.findByRole("menu");

    expect(within(menu).getByText(USER.fullName)).toBeVisible();
    expect(within(menu).getByText(USER.email)).toBeVisible();

    const signOut = within(menu).getByRole("menuitem", { name: "Sign out" });

    expect(signOut).toHaveAttribute("type", "submit");

    fireEvent.click(signOut);

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
  });

  it("без cookie уводит на sign-in, не спрашивая backend", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(DocumentsPage({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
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

    await expect(DocumentsPage({})).rejects.toThrow(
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
    stubFetch(() => Response.json({ user: { email: "grace@example.com" } }));

    await expect(DocumentsPage({})).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });
});
