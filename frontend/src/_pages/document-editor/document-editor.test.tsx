import { fireEvent, render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DocumentEditorPage,
  generateDocumentEditorMetadata,
} from "./document-editor";
import { userSignOutAction } from "~/packages/users/users";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

// Действие выхода ходит в backend и удаляет cookie — здесь проверяется только,
// что меню пользователя его предлагает и форма его отправляет.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
}));

const TOKEN = "raw-session-token";

// Инициалы не совпадают с участниками документа (YB, MK), иначе проверка
// подвала сайдбара нашла бы аватар из верхней панели.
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

const pageProperties = (
  id: string,
): Parameters<typeof DocumentEditorPage>[0] => ({
  params: Promise.resolve({ id }),
});

const renderSignedIn = async (
  id = "weekly-plan",
): Promise<ReturnType<typeof vi.fn>> => {
  const fetchMock = stubFetch(() => Response.json({ user: USER }));

  render(await DocumentEditorPage(pageProperties(id)));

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

describe("DocumentEditorPage", () => {
  it("рисует документ: заголовок, Priorities, цитату, Notes", async () => {
    await renderSignedIn();

    const document = screen.getByRole("article", { name: "Weekly plan" });

    expect(
      within(document).getByRole("heading", { level: 1, name: "Weekly plan" }),
    ).toBeVisible();
    expect(within(document).getByText("Edited 2 minutes ago")).toBeVisible();
    expect(
      within(document).getByText(/^Three things matter this week/),
    ).toBeVisible();

    const priorities = within(document).getByRole("list", {
      name: "Priorities",
    });
    const checkboxes = within(priorities).getAllByRole("checkbox");

    expect(checkboxes).toHaveLength(3);
    expect(
      within(priorities).getByRole("checkbox", {
        name: "Send the revised estimate",
      }),
    ).toBeChecked();
    for (const name of [
      "Draft the onboarding email sequence",
      "Review the pricing page copy with Maria",
    ]) {
      expect(
        within(priorities).getByRole("checkbox", { name }),
      ).not.toBeChecked();
    }
    // Только показывают состояние: выключены и вне порядка табуляции.
    for (const checkbox of checkboxes) {
      expect(checkbox).toBeDisabled();
    }
    expect(
      within(priorities).getByText("Send the revised estimate"),
    ).toHaveClass("line-through");

    const quote = within(document)
      .getByText(
        "If a task has been carried over twice, it either gets scheduled or dropped.",
      )
      .closest("blockquote");

    expect(quote).not.toBeNull();

    const notes = within(document).getByRole("list", { name: "Notes" });

    expect(
      within(notes)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Thursday standup moves to 11:00",
      "Ask about the new invoicing flow before the demo",
    ]);

    // Документ статичен: ничего редактируемого.
    expect(document.querySelector("[contenteditable]")).toBeNull();
    expect(within(document).queryByRole("textbox")).toBeNull();
  });

  it("неизвестный id — notFound", async () => {
    stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("product-roadmap-q4")),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("верхняя панель: крошка Documents ведёт на /, кнопки неактивны", async () => {
    await renderSignedIn();

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });

    expect(
      within(breadcrumb).getByRole("link", { name: "Documents" }),
    ).toHaveAttribute("href", "/");
    expect(within(breadcrumb).getByText("Weekly plan")).toHaveAttribute(
      "aria-current",
      "page",
    );

    expect(screen.getByText("Saved")).toBeVisible();
    expect(
      screen.getByText("Shared with Yaroslav B. and Maria K."),
    ).toBeInTheDocument();

    for (const name of ["Share", "More options"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }

    const toolbar = screen.getByRole("group", { name: "Formatting" });
    const tools = within(toolbar).getAllByRole("button");

    expect(
      tools.map((tool) => tool.getAttribute("aria-label") ?? tool.textContent),
    ).toEqual([
      "Paragraph",
      "Bold",
      "Italic",
      "Underline",
      "Bulleted list",
      "Checklist",
      "Quote",
      "Link",
    ]);
    for (const tool of tools) {
      expect(tool).toHaveAttribute("aria-disabled", "true");
    }
    expect(
      within(toolbar).getByRole("button", { name: "Bold" }),
    ).toHaveAttribute("aria-pressed", "true");

    expect(screen.getByText("182 words")).toBeVisible();
    expect(screen.getByText("Created 14 Sep")).toBeVisible();
  });

  it("сайдбар: Recent с активным Weekly plan, остальное неактивно", async () => {
    await renderSignedIn();

    const recent = screen.getByRole("navigation", { name: "Recent" });
    const links = within(recent).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Weekly plan2 min ago",
      "Interview questionsYesterday",
      "Reading listTuesday",
      "Trip checklist12 Sep",
    ]);

    const [active, ...inactive] = links;

    expect(active).toHaveAttribute("href", "/documents/weekly-plan");
    expect(active).toHaveAttribute("aria-current", "page");
    for (const link of inactive) {
      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).not.toHaveAttribute("href");
    }

    expect(
      screen.getByRole("button", { name: "New document" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("searchbox", { name: "Search documents" }),
    ).toHaveAttribute("aria-disabled", "true");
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

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
  });

  // Сначала сессия, потом 404: без входа не видно, какие id существуют.
  it("неизвестный id без cookie — sign-in, а не notFound", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("no-such-document")),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(notFound).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Сессию отозвали на другом устройстве: cookie есть, backend отвечает 401.
  it("с отозванной сессией уводит на /session-expired", async () => {
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      DocumentEditorPage(pageProperties("weekly-plan")),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
    expect(cookieStore.delete).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each([
    ["weekly-plan", "Weekly plan · Syncpad"],
    ["no-such-document", "Syncpad"],
  ])("заголовок вкладки для %s — %s", async (id, title) => {
    await expect(
      generateDocumentEditorMetadata(pageProperties(id)),
    ).resolves.toEqual({ title });
  });

  it("без cookie уводит на sign-in, не спрашивая backend", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("weekly-plan")),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
