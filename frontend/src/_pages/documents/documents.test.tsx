import { fireEvent, render, screen, within } from "@testing-library/react";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "./documents";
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
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PAGE_SIZE = 8;

const USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "grace@example.com",
  fullName: "Grace Brewster Hopper",
};

type SummaryDocument = {
  id: string;
  title: string;
  excerpt: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

// Документы пользователя, новые сверху: первый правлен 5 минут назад,
// каждый следующий на час раньше.
const makeDocuments = (count: number): SummaryDocument[] => {
  const now = Date.now();

  return Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    title: `Document ${index + 1}`,
    excerpt: `First lines of document ${index + 1}`,
    version: 30 - index,
    createdAt: new Date(now - 30 * 24 * HOUR).toISOString(),
    updatedAt: new Date(now - index * HOUR - 5 * MINUTE).toISOString(),
  }));
};

const getEditedLabel = (index: number): string => {
  if (index === 0) {
    return "5 minutes ago";
  }

  return index === 1 ? "1 hour ago" : `${index} hours ago`;
};

const cookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};

type FetchMock = ReturnType<typeof vi.fn>;

const stubFetch = (response: (url: string) => Response): FetchMock => {
  const fetchMock = vi.fn((url: string) => Promise.resolve(response(url)));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

// Backend страницы: пользователь на /auth/me и страница списка на
// /documents?page=&pageSize= — как её режет backend: за последней
// страницей пустой список и настоящий total.
const stubBackend = (documents: readonly SummaryDocument[]): FetchMock => {
  return stubFetch((url) => {
    if (url.endsWith("/auth/me")) {
      return Response.json({ user: USER });
    }

    const query = new URL(url).searchParams;
    const page = Number(query.get("page"));
    const pageSize = Number(query.get("pageSize"));

    return Response.json({
      items: documents.slice((page - 1) * pageSize, page * pageSize),
      total: documents.length,
      page,
      pageSize,
    });
  });
};

type SearchParameters = Record<string, string | string[] | undefined>;

const pageProperties = (
  searchParameters: SearchParameters = {},
): Parameters<typeof DocumentsPage>[0] => ({
  searchParams: Promise.resolve(searchParameters),
});

const renderSignedIn = async (
  searchParameters: SearchParameters = {},
  documents: readonly SummaryDocument[] = makeDocuments(12),
): Promise<FetchMock> => {
  const fetchMock = stubBackend(documents);

  render(await DocumentsPage(pageProperties(searchParameters)));

  return fetchMock;
};

const getListRequestUrls = (fetchMock: FetchMock): string[] => {
  return fetchMock.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.includes("/documents?"));
};

const getPageLabel = (text: string): HTMLElement => {
  return screen.getByText(
    (_, element) => element?.tagName === "P" && element.textContent === text,
  );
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
  it("карточный вид: Recently edited — первые 8 документов из GET /documents", async () => {
    const documents = makeDocuments(12);
    const fetchMock = await renderSignedIn({}, documents);

    expect(getListRequestUrls(fetchMock)).toEqual([
      "http://localhost:3001/documents?page=1&pageSize=8",
    ]);
    expect(
      screen.getByRole("heading", { level: 1, name: "All documents" }),
    ).toBeVisible();
    expect(screen.getByText("12 documents")).toBeVisible();
    expect(screen.queryByText(/people editing/)).toBeNull();

    // Закреплять документы пока нельзя: секции Pinned нет.
    expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();

    const recent = screen.getByRole("region", { name: "Recently edited" });
    const rows = within(recent).getAllByRole("listitem");

    expect(rows).toHaveLength(PAGE_SIZE);
    documents.slice(0, PAGE_SIZE).forEach((document, index) => {
      const row = rows[index];

      expect(row).toBeDefined();
      if (!row) {
        return;
      }

      expect(
        within(row).getByRole("link", { name: document.title }),
      ).toHaveAttribute("href", `/documents/${document.id}`);
      expect(within(row).getByText(document.excerpt)).toBeVisible();
      expect(within(row).getByText(getEditedLabel(index))).toBeVisible();
      // Единственный аватар — владельца.
      expect(within(row).getByText("GH")).toBeInTheDocument();
    });
    expect(screen.queryByText("Document 9")).toBeNull();
  });

  it("один документ — «1 document»", async () => {
    await renderSignedIn({}, makeDocuments(1));

    expect(screen.getByText("1 document")).toBeVisible();
  });

  it("сайдбар: All documents со счётчиком, прочие неактивны и без чисел", async () => {
    await renderSignedIn();

    const nav = screen.getByRole("navigation", { name: "Documents" });
    const links = within(nav).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "All documents12",
      "Shared with me",
      "Recent",
      "Archive",
    ]);
    expect(
      within(nav).getByRole("link", { current: "page" }),
    ).toHaveTextContent("All documents");
    expect(
      within(nav).getByRole("link", { name: /^All documents/ }),
    ).toHaveAttribute("href", "/");
    // Число отделено от подписи для screen reader: не «All documents12».
    expect(
      within(nav).getByRole("link", { name: "All documents, 12" }),
    ).toBeInTheDocument();

    // Разделы без экранов: ссылки без href, вне порядка табуляции.
    for (const name of ["Shared with me", "Recent", "Archive"]) {
      const link = within(nav).getByRole("link", { name });

      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).not.toHaveAttribute("href");
    }

    const activity = screen.getByRole("link", { name: "Activity" });

    expect(activity).toHaveAttribute("aria-disabled", "true");
    expect(activity).not.toHaveAttribute("href");

    expect(screen.queryByText("Spaces")).toBeNull();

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
    ["с view=cards и page=2", { view: "cards", page: "2" }],
  ])("%s — карточный вид, первая страница", async (_, searchParameters) => {
    const fetchMock = await renderSignedIn(searchParameters);

    expect(getListRequestUrls(fetchMock)).toEqual([
      "http://localhost:3001/documents?page=1&pageSize=8",
    ]);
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

  it("?view=table — первая страница таблицы из GET /documents", async () => {
    const documents = makeDocuments(12);
    const fetchMock = await renderSignedIn({ view: "table" }, documents);

    expect(getListRequestUrls(fetchMock)).toEqual([
      "http://localhost:3001/documents?page=1&pageSize=8",
    ]);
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

    // Колонок без данных (Space, Shared with) нет.
    const headerNames = [
      "Select all documents",
      "Name",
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

    expect(rows).toHaveLength(PAGE_SIZE);
    documents.slice(0, PAGE_SIZE).forEach((document, index) => {
      const row = rows[index];

      expect(row).toBeDefined();
      if (!row) {
        return;
      }

      expect(
        within(row).getByRole("checkbox", { name: `Select ${document.title}` }),
      ).not.toBeChecked();
      expect(
        within(row).getByRole("link", { name: document.title }),
      ).toHaveAttribute("href", `/documents/${document.id}`);
      expect(within(row).getByText(String(document.version))).toBeVisible();
      expect(
        within(row).getByText(`${getEditedLabel(index)} · You`),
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
    expect(screen.queryByText(/editing$/)).toBeNull();
    expect(screen.queryByText("Shared")).toBeNull();

    expect(screen.getByText("Showing 1–8 of 12 documents")).toBeVisible();
    expect(getPageLabel("Page 1 of 2")).toBeVisible();

    const pagination = screen.getByRole("navigation", { name: "Pagination" });

    // Первая страница: First и Previous — disabled кнопки, Next и Last —
    // ссылки на вторую.
    for (const name of ["First page", "Previous page"]) {
      expect(within(pagination).getByRole("button", { name })).toBeDisabled();
    }
    for (const name of ["Next page", "Last page"]) {
      expect(within(pagination).getByRole("link", { name })).toHaveAttribute(
        "href",
        "/?view=table&page=2",
      );
    }
    for (const name of [/^Filter/, /^Columns/]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    expect(screen.queryByRole("button", { name: /^Last edited/ })).toBeNull();

    expect(screen.getByRole("link", { name: "Table view" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("?view=table&page=2 — последняя страница: строки 9–12, Next и Last disabled", async () => {
    const documents = makeDocuments(12);
    const fetchMock = await renderSignedIn(
      { view: "table", page: "2" },
      documents,
    );

    expect(getListRequestUrls(fetchMock)).toEqual([
      "http://localhost:3001/documents?page=2&pageSize=8",
    ]);

    const table = screen.getByRole("table", { name: "All documents" });
    const body = within(table).getAllByRole("rowgroup")[1];

    expect(body && within(body).getAllByRole("row")).toHaveLength(4);
    expect(
      within(table).getByRole("link", { name: "Document 9" }),
    ).toBeVisible();
    expect(
      within(table).queryByRole("link", { name: "Document 8" }),
    ).toBeNull();

    expect(screen.getByText("Showing 9–12 of 12 documents")).toBeVisible();
    expect(getPageLabel("Page 2 of 2")).toBeVisible();

    const pagination = screen.getByRole("navigation", { name: "Pagination" });

    for (const name of ["First page", "Previous page"]) {
      expect(within(pagination).getByRole("link", { name })).toHaveAttribute(
        "href",
        "/?view=table",
      );
    }
    for (const name of ["Next page", "Last page"]) {
      expect(within(pagination).getByRole("button", { name })).toBeDisabled();
    }
  });

  it("средняя страница: все четыре шага — ссылки", async () => {
    await renderSignedIn({ view: "table", page: "2" }, makeDocuments(20));

    expect(screen.getByText("Showing 9–16 of 20 documents")).toBeVisible();
    expect(getPageLabel("Page 2 of 3")).toBeVisible();

    const pagination = screen.getByRole("navigation", { name: "Pagination" });
    const hrefs = within(pagination)
      .getAllByRole("link")
      .map((link) => [
        link.getAttribute("aria-label"),
        link.getAttribute("href"),
      ]);

    expect(hrefs).toEqual([
      ["First page", "/?view=table"],
      ["Previous page", "/?view=table"],
      ["Next page", "/?view=table&page=3"],
      ["Last page", "/?view=table&page=3"],
    ]);
    expect(within(pagination).queryByRole("button")).toBeNull();
  });

  // Next и Last расходятся только при трёх страницах и больше.
  it("первая из трёх страниц: Next — на вторую, Last — на третью", async () => {
    await renderSignedIn({ view: "table" }, makeDocuments(20));

    expect(getPageLabel("Page 1 of 3")).toBeVisible();

    const pagination = screen.getByRole("navigation", { name: "Pagination" });

    expect(
      within(pagination).getByRole("link", { name: "Next page" }),
    ).toHaveAttribute("href", "/?view=table&page=2");
    expect(
      within(pagination).getByRole("link", { name: "Last page" }),
    ).toHaveAttribute("href", "/?view=table&page=3");
  });

  it("одна страница: все четыре шага disabled", async () => {
    await renderSignedIn({ view: "table" }, makeDocuments(3));

    expect(screen.getByText("Showing 1–3 of 3 documents")).toBeVisible();
    expect(getPageLabel("Page 1 of 1")).toBeVisible();

    const pagination = screen.getByRole("navigation", { name: "Pagination" });

    expect(within(pagination).queryAllByRole("link")).toHaveLength(0);
    for (const button of within(pagination).getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });

  it("страница за последней уводит на последнюю", async () => {
    const fetchMock = stubBackend(makeDocuments(12));

    await expect(
      DocumentsPage(pageProperties({ view: "table", page: "7" })),
    ).rejects.toThrow("NEXT_REDIRECT /?view=table&page=2");
    expect(getListRequestUrls(fetchMock)).toEqual([
      "http://localhost:3001/documents?page=7&pageSize=8",
    ]);
  });

  it("без документов страница 3 уводит на первую, где empty state", async () => {
    stubBackend([]);

    await expect(
      DocumentsPage(pageProperties({ view: "table", page: "3" })),
    ).rejects.toThrow("NEXT_REDIRECT /?view=table");
  });

  it.each([["abc"], ["0"], ["-1"], ["1.5"]])(
    "page=%s — первая страница",
    async (page) => {
      const fetchMock = await renderSignedIn({ view: "table", page });

      expect(getListRequestUrls(fetchMock)).toEqual([
        "http://localhost:3001/documents?page=1&pageSize=8",
      ]);
      expect(getPageLabel("Page 1 of 2")).toBeVisible();
    },
  );

  it.each([
    ["карточный вид", {}],
    ["таблица", { view: "table" }],
  ])(
    "без документов — empty state со ссылкой New document (%s)",
    async (_, searchParameters) => {
      await renderSignedIn(searchParameters, []);

      expect(screen.getByText("0 documents")).toBeVisible();
      expect(
        within(screen.getByRole("navigation", { name: "Documents" })).getByRole(
          "link",
          { name: /^All documents/ },
        ),
      ).toHaveAccessibleName("All documents, 0");

      const empty = screen.getByRole("region", { name: "No documents yet" });
      const newDocument = within(empty).getByRole("link", {
        name: "New document",
      });

      expect(newDocument.getAttribute("href")).toMatch(
        /^\/documents\/new\?draft=[\da-f-]{36}$/,
      );
      expect(
        screen.queryByRole("region", { name: "Recently edited" }),
      ).toBeNull();
      expect(screen.queryByRole("table")).toBeNull();
      expect(
        screen.queryByRole("navigation", { name: "Pagination" }),
      ).toBeNull();
    },
  );

  it("выбор строк: счётчик, панель действий, Select all", async () => {
    const documents = makeDocuments(12);

    await renderSignedIn({ view: "table" }, documents);

    // Строка статуса есть в DOM до любого выбора, иначе screen reader может
    // не объявить первое изменение.
    const status = screen.getByRole("status");
    const selectAll = screen.getByRole("checkbox", {
      name: "Select all documents",
    });
    const rowCheckboxes = documents
      .slice(0, PAGE_SIZE)
      .map((document) =>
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
      screen.getByRole("checkbox", { name: "Select Document 1" }),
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
      screen.getByRole("checkbox", { name: "Select Document 2" }),
    );

    expectSelected(2);

    fireEvent.click(selectAll);

    expectSelected(PAGE_SIZE);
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

    const last = screen.getByRole("checkbox", { name: "Select Document 8" });

    fireEvent.click(last);
    expectSelected(1);
    fireEvent.click(last);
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
      screen.getByRole("checkbox", { name: "Select Document 5" }),
    );

    expect(selectAll).toHaveAttribute("data-state", "indeterminate");
    expect(selectAll.querySelector(minusIcon)).not.toBeNull();
    expect(selectAll.querySelector(checkIcon)).toBeNull();

    fireEvent.click(selectAll);

    expect(selectAll).toHaveAttribute("data-state", "checked");
    expect(selectAll.querySelector(checkIcon)).not.toBeNull();
    expect(selectAll.querySelector(minusIcon)).toBeNull();
  });

  it("подвал сайдбара: пользователь из GET /auth/me и выход из его меню", async () => {
    const fetchMock = await renderSignedIn();

    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/auth/me"),
    ) as unknown as [string, RequestInit] | undefined;

    expect(call).toBeDefined();
    expect(new Headers(call?.[1].headers).get("authorization")).toBe(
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
    const fetchMock = stubBackend(makeDocuments(3));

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
    stubFetch((url) =>
      url.endsWith("/auth/me")
        ? Response.json({ user: { email: "grace@example.com" } })
        : Response.json({ items: [], total: 0, page: 1, pageSize: 8 }),
    );

    await expect(DocumentsPage(pageProperties())).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });

  it("ответ /documents не той формы — ошибка, а не пустая страница", async () => {
    stubFetch((url) =>
      url.endsWith("/auth/me")
        ? Response.json({ user: USER })
        : Response.json({ items: [], total: "0", page: 1, pageSize: 8 }),
    );

    await expect(DocumentsPage(pageProperties())).rejects.toThrow(
      "Something went wrong. Please try again.",
    );
  });
});
