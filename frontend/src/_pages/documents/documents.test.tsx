import { fireEvent, render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "./documents";
import {
  PINNED_DOCUMENTS,
  RECENT_DOCUMENTS,
  SIDEBAR_NAV_ITEMS,
  TABLE_DOCUMENTS,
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

type SearchParameters = Record<string, string | string[] | undefined>;

const pageProperties = (
  searchParameters: SearchParameters = {},
): Parameters<typeof DocumentsPage>[0] => ({
  searchParams: Promise.resolve(searchParameters),
});

const renderSignedIn = async (
  searchParameters: SearchParameters = {},
): Promise<ReturnType<typeof vi.fn>> => {
  const fetchMock = stubFetch(() => Response.json({ user: USER }));

  render(await DocumentsPage(pageProperties(searchParameters)));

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

    // «New document» открывает пустой документ; поиск пока ничего не делает:
    // помечен неактивным, в него нельзя печатать.
    const newDocument = screen.getByRole("link", { name: "New document" });

    expect(newDocument.getAttribute("href")).toMatch(
      /^\/documents\/new\?draft=[\da-f-]{36}$/,
    );
    expect(newDocument).not.toHaveAttribute("aria-disabled");

    const search = screen.getByRole("searchbox", { name: "Search documents" });

    expect(search).toBe(screen.getByPlaceholderText("Search"));
    expect(search).toHaveAttribute("aria-disabled", "true");
    expect(search).toHaveAttribute("readonly");
  });

  it.each([
    ["без параметра", {}],
    ["с неизвестным view", { view: "grid" }],
    ["с повтором view", { view: ["table", "cards"] }],
    ["с view=cards", { view: "cards" }],
  ])("%s — карточный вид", async (_, searchParameters) => {
    await renderSignedIn(searchParameters);

    expect(screen.getByRole("region", { name: "Pinned" })).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Recently edited" }),
    ).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Last edited/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Filter/ })).toBeNull();

    const cardView = screen.getByRole("link", { name: "Card view" });
    const tableView = screen.getByRole("link", { name: "Table view" });

    expect(cardView).toHaveAttribute("aria-current", "true");
    expect(cardView).toHaveAttribute("href", "/?view=cards");
    expect(tableView).not.toHaveAttribute("aria-current");
    expect(tableView).toHaveAttribute("href", "/?view=table");
  });

  it("?view=table — таблица из 8 документов вместо карточек", async () => {
    await renderSignedIn({ view: "table" });

    expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Recently edited" }),
    ).toBeNull();

    const table = screen.getByRole("table", { name: "All documents" });
    const [head, body] = within(table).getAllByRole("rowgroup");

    expect(head).toBeDefined();
    expect(body).toBeDefined();
    if (!head || !body) {
      return;
    }

    const headerNames = [
      "Select all documents",
      "Name",
      "Space",
      "Shared with",
      "Versions",
      "Last edited",
      "Actions",
    ];

    expect(within(head).getAllByRole("columnheader")).toHaveLength(
      headerNames.length,
    );
    for (const name of headerNames) {
      expect(within(head).getByRole("columnheader", { name })).toHaveAttribute(
        "scope",
        "col",
      );
    }
    expect(
      within(head).getByRole("columnheader", { name: "Last edited" }),
    ).toHaveAttribute("aria-sort", "descending");

    const rows = within(body).getAllByRole("row");

    expect(rows).toHaveLength(8);
    TABLE_DOCUMENTS.forEach((document, index) => {
      const row = rows[index];

      expect(row).toBeDefined();
      if (!row) {
        return;
      }

      expect(
        within(row).getByRole("checkbox", { name: `Select ${document.title}` }),
      ).not.toBeChecked();
      expect(within(row).getByText(document.title)).toBeVisible();
      expect(within(row).getByText(document.space)).toBeVisible();
      expect(within(row).getByText(String(document.versions))).toBeVisible();
      expect(
        within(row).getByText(`${document.editedLabel} · ${document.editedBy}`),
      ).toBeVisible();
      const moreOptions = within(row).getByRole("button", {
        name: `More options for ${document.title}`,
      });

      expect(moreOptions).toHaveAttribute("aria-disabled", "true");
      // Скрыта до hover, но видна при фокусе с клавиатуры и на устройствах
      // без hover. jsdom не считает CSS, поэтому проверяются классы.
      expect(moreOptions).toHaveClass(
        "opacity-0",
        "focus-visible:opacity-100",
        "[@media(hover:none)]:opacity-100",
      );
    });

    const [weeklyPlan, , , interviewQuestions, , teamHandbook] = rows;

    expect(
      weeklyPlan && within(weeklyPlan).getByText("2 editing"),
    ).toBeVisible();
    expect(
      interviewQuestions && within(interviewQuestions).getByText("Shared"),
    ).toBeVisible();
    expect(
      teamHandbook && within(teamHandbook).getByText("3 comments"),
    ).toBeInTheDocument();
    expect(teamHandbook && within(teamHandbook).getByText("+4")).toBeVisible();
    expect(
      teamHandbook && within(teamHandbook).getByText("Shared with 6 people"),
    ).toBeInTheDocument();

    expect(screen.getByText("Showing 1–8 of 12 documents")).toBeVisible();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" && element.textContent === "Page 1 of 2",
      ),
    ).toBeVisible();

    // Первая страница: First и Previous действительно disabled, Next и Last
    // пока без поведения — aria-disabled, как прочие неактивные элементы.
    for (const name of ["First page", "Previous page"]) {
      const button = screen.getByRole("button", { name });

      expect(button).toBeDisabled();
      expect(button).not.toHaveAttribute("aria-disabled");
    }
    for (const name of [/^Filter/, /^Columns/, "Next page", "Last page"]) {
      const button = screen.getByRole("button", { name });

      expect(button).toBeEnabled();
      expect(button).toHaveAttribute("aria-disabled", "true");
    }
    expect(screen.queryByRole("button", { name: /^Last edited/ })).toBeNull();

    expect(screen.getByRole("link", { name: "Table view" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("link", { name: "Card view" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("выбор строк: счётчик, панель действий, Select all", async () => {
    await renderSignedIn({ view: "table" });

    // Строка статуса есть в DOM до любого выбора, иначе screen reader может
    // не объявить первое изменение.
    const status = screen.getByRole("status");
    const selectAll = screen.getByRole("checkbox", {
      name: "Select all documents",
    });
    const rowCheckboxes = TABLE_DOCUMENTS.map((document) =>
      screen.getByRole("checkbox", { name: `Select ${document.title}` }),
    );

    const table = screen.getByRole("table", { name: "All documents" });

    // Видимый счётчик на панели и строка статуса. Без выбора между строкой
    // статуса и таблицей нет ничего — ни панели, ни пустого места под неё;
    // с выбором там ровно панель.
    const expectSelected = (count: number): void => {
      const between = status.nextElementSibling;

      if (count === 0) {
        expect(status).toBeEmptyDOMElement();
        expect(between?.contains(table)).toBe(true);
        expect(
          screen.queryByText(/ selected$/, { ignore: "[role=status]" }),
        ).toBeNull();
        expect(
          screen.queryByRole("button", { name: "Move to space" }),
        ).toBeNull();

        return;
      }

      expect(status).toHaveTextContent(`${count} selected`);
      expect(between?.contains(table)).toBe(false);
      expect(between).toContainElement(
        screen.getByText(`${count} selected`, { ignore: "[role=status]" }),
      );
      expect(between).toContainElement(
        screen.getByRole("button", { name: "Move to space" }),
      );
      expect(between?.nextElementSibling?.contains(table)).toBe(true);
    };

    expectSelected(0);

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Weekly plan" }),
    );

    expectSelected(1);
    expect(selectAll).toHaveAttribute("aria-checked", "mixed");
    for (const name of ["Move to space", "Share", "Archive"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Product roadmap Q4" }),
    );

    expectSelected(2);

    fireEvent.click(selectAll);

    expectSelected(8);
    expect(selectAll).toBeChecked();
    for (const checkbox of rowCheckboxes) {
      expect(checkbox).toBeChecked();
    }

    fireEvent.click(selectAll);

    expect(selectAll).not.toBeChecked();
    for (const checkbox of rowCheckboxes) {
      expect(checkbox).not.toBeChecked();
    }
    expectSelected(0);

    const tripChecklist = screen.getByRole("checkbox", {
      name: "Select Trip checklist",
    });

    fireEvent.click(tripChecklist);
    expectSelected(1);
    fireEvent.click(tripChecklist);
    expectSelected(0);
  });

  // Частичный выбор выглядит иначе, чем полный: минус вместо галочки.
  it("Select all: минус при частичном выборе, галочка при полном", async () => {
    await renderSignedIn({ view: "table" });

    const selectAll = screen.getByRole("checkbox", {
      name: "Select all documents",
    });
    const checkIcon = "[data-slot=checkbox-check-icon]";
    const minusIcon = "[data-slot=checkbox-indeterminate-icon]";

    expect(selectAll.querySelector(checkIcon)).toBeNull();
    expect(selectAll.querySelector(minusIcon)).toBeNull();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Reading list" }),
    );

    expect(selectAll).toHaveAttribute("data-state", "indeterminate");
    expect(selectAll.querySelector(minusIcon)).not.toBeNull();
    expect(selectAll.querySelector(checkIcon)).toBeNull();

    fireEvent.click(selectAll);

    expect(selectAll).toHaveAttribute("data-state", "checked");
    expect(selectAll.querySelector(checkIcon)).not.toBeNull();
    expect(selectAll.querySelector(minusIcon)).toBeNull();
    expect(
      screen
        .getByRole("checkbox", { name: "Select Reading list" })
        .querySelector(checkIcon),
    ).not.toBeNull();
  });

  // Редактор есть только у Weekly plan: остальные документы не открываются.
  it("карточка Weekly plan ведёт в редактор, остальные карточки — нет", async () => {
    await renderSignedIn();

    const pinned = screen.getByRole("region", { name: "Pinned" });

    expect(within(pinned).getAllByRole("link")).toHaveLength(1);
    expect(
      within(
        within(pinned).getByRole("article", { name: "Weekly plan" }),
      ).getByRole("link", { name: "Weekly plan" }),
    ).toHaveAttribute("href", "/documents/weekly-plan");
  });

  it("строка Weekly plan ведёт в редактор, остальные строки — нет", async () => {
    await renderSignedIn({ view: "table" });

    const table = screen.getByRole("table", { name: "All documents" });

    expect(
      within(table).getByRole("link", { name: "Weekly plan" }),
    ).toHaveAttribute("href", "/documents/weekly-plan");

    for (const document of TABLE_DOCUMENTS.slice(1)) {
      const link = within(table).getByRole("link", { name: document.title });

      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).not.toHaveAttribute("href");
    }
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

    await expect(DocumentsPage(pageProperties())).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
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

    await expect(DocumentsPage(pageProperties())).rejects.toThrow(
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

    await expect(DocumentsPage(pageProperties())).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });
});
