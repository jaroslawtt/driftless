import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type DocumentListItem,
  type DocumentsColumn,
  type DocumentsQuery,
  type DocumentsTab,
} from "../../types/types";
import { DocumentActionsProvider } from "../document-actions-provider/document-actions-provider";
import { DocumentsColumnsProvider } from "../documents-columns-provider/documents-columns-provider";
import { DocumentsTable } from "./documents-table";
import { AvatarTone } from "~/libs/enums/enums";
import { documentsTrashAction } from "~/packages/documents/documents";

const router = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => router),
  unstable_rethrow: vi.fn(),
}));

// Действия строк здесь не вызываются; провайдеру нужны только их имена.
vi.mock("~/packages/documents/documents", () => ({
  documentsArchiveAction: vi.fn(),
  documentsPurgeAction: vi.fn(),
  documentsRestoreAction: vi.fn(),
  documentsTrashAction: vi.fn(),
  documentsUnarchiveAction: vi.fn(),
}));

// Document 2 на «All documents» — общий: им поделилась Ada Lovelace с
// правом правки (ADR-0013, решение 4).
const makeItems = (tab: DocumentsTab): DocumentListItem[] => {
  return [1, 2, 3].map((index) => ({
    id: `00000000-0000-4000-8000-00000000000${String(index)}`,
    title: `Document ${String(index)}`,
    excerpt: "",
    version: index,
    href: `/documents/${String(index)}`,
    editedLabel: `${String(index)} hours ago`,
    createdLabel: `${String(index)} Sep`,
    sharing:
      tab === "owned" && index === 2
        ? {
            ownerEmail: "ada@example.com",
            ownerFullName: "Ada Lovelace",
            role: "editor",
          }
        : null,
    trash:
      tab === "trashed"
        ? { deletedLabel: "Deleted 1 day ago", purgeLabel: "in 29 days" }
        : null,
  }));
};

// Cookie браузера и значение, прочитанное сервером, — одно и то же.
const setColumnsCookie = (hiddenColumns: readonly DocumentsColumn[]): void => {
  document.cookie = `documents-hidden-columns=${hiddenColumns.join("%2C")}; Path=/`;
};

// Без hiddenColumns — как без cookie: скрыта только Created.
const renderTable = (
  tab: DocumentsTab = "owned",
  query: DocumentsQuery = {},
  hiddenColumns: readonly DocumentsColumn[] = ["created"],
  documents: readonly DocumentListItem[] = makeItems(tab),
): void => {
  setColumnsCookie(hiddenColumns);
  render(
    <DocumentActionsProvider path="/?view=table">
      <DocumentsColumnsProvider hiddenColumns={hiddenColumns}>
        <DocumentsTable
          tab={tab}
          documents={documents}
          owner={{ initials: "GH", tone: AvatarTone.DARK }}
          query={query}
          page={1}
        />
      </DocumentsColumnsProvider>
    </DocumentActionsProvider>,
  );
};

const getHeaderNames = (): (string | null)[] => {
  return screen
    .getAllByRole("columnheader")
    .map((header) => header.textContent);
};

const getHeader = (name: string): HTMLElement => {
  return screen.getByRole("columnheader", { name });
};

// Заголовки с aria-sort: имя и значение.
const getSorted = (): [string | null, string | null][] => {
  return screen
    .getAllByRole("columnheader")
    .filter((header) => header.hasAttribute("aria-sort"))
    .map((header) => [header.textContent, header.getAttribute("aria-sort")]);
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.cookie = "documents-hidden-columns=; Path=/; Max-Age=0";
});

describe("DocumentsTable: сортировка по заголовку (document-filters/03)", () => {
  it("по умолчанию aria-sort=descending только на Last edited; Versions не сортируется", () => {
    renderTable();

    expect(getSorted()).toEqual([["Last edited", "descending"]]);
    expect(
      within(getHeader("Name")).getByRole("button", { name: "Name" }),
    ).toBeVisible();
    expect(
      within(getHeader("Last edited")).getByRole("button", {
        name: "Last edited",
      }),
    ).toBeVisible();
    expect(within(getHeader("Versions")).queryByRole("button")).toBeNull();
  });

  it("Trash: по умолчанию aria-sort=descending на Deleted", () => {
    renderTable("trashed");

    expect(getSorted()).toEqual([["Deleted", "descending"]]);
  });

  it.each([
    ["title-asc", [["Name", "ascending"]]],
    ["title-desc", [["Name", "descending"]]],
    ["edited-asc", [["Last edited", "ascending"]]],
    // Created скрыта по умолчанию: ни один заголовок не помечен.
    ["created-desc", []],
  ] as const)("sort=%s — aria-sort %j", (sort, sorted) => {
    renderTable("owned", { sort });

    expect(getSorted()).toEqual(sorted);
  });

  it("клик по Name — title-asc без page, с фильтрами; клик по Name при title-asc — title-desc", () => {
    renderTable("owned", { q: "draft", edited: "7d" });

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?view=table&q=draft&edited=7d&sort=title-asc",
      { scroll: false },
    );

    cleanup();
    renderTable("owned", { q: "draft", edited: "7d", sort: "title-asc" });
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?view=table&q=draft&edited=7d&sort=title-desc",
      { scroll: false },
    );
  });

  it("клик по Last edited при порядке по умолчанию — edited-asc; при edited-asc — адрес без sort", () => {
    renderTable();

    fireEvent.click(screen.getByRole("button", { name: "Last edited" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?view=table&sort=edited-asc",
      { scroll: false },
    );

    cleanup();
    renderTable("owned", { sort: "edited-asc" });
    fireEvent.click(screen.getByRole("button", { name: "Last edited" }));
    expect(router.replace).toHaveBeenLastCalledWith("/?view=table", {
      scroll: false,
    });
  });

  it("первый клик по другой колонке — её направление по умолчанию: Last edited при title-asc — edited-desc", () => {
    renderTable("owned", { sort: "title-asc" });

    fireEvent.click(screen.getByRole("button", { name: "Last edited" }));
    expect(router.replace).toHaveBeenLastCalledWith("/?view=table", {
      scroll: false,
    });
  });

  it.each([
    // Направление по умолчанию у ключа колонки, а не противоположное
    // текущему: здесь они расходятся.
    ["edited-asc", "Name", "/?view=table&sort=title-asc"],
    ["title-desc", "Last edited", "/?view=table"],
    ["created-asc", "Name", "/?view=table&sort=title-asc"],
  ] as const)("sort=%s: первый клик по «%s» — %s", (sort, column, path) => {
    renderTable("owned", { sort });

    fireEvent.click(screen.getByRole("button", { name: column }));
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(path, {
      scroll: false,
    });
  });

  it.each([
    ["title-asc", "Name", true],
    ["title-desc", "Name", false],
    ["edited-asc", "Last edited", true],
    ["edited-desc", "Last edited", false],
  ] as const)(
    "sort=%s: шеврон на «%s» повёрнут вверх — %s",
    (sort, column, isUp) => {
      renderTable("owned", { sort });

      const icons = getHeader(column).querySelectorAll("svg");

      expect(icons).toHaveLength(1);
      expect(icons[0]?.classList.contains("rotate-180")).toBe(isUp);
    },
  );

  it("на несортированной колонке шеврона нет", () => {
    renderTable("owned", { sort: "title-asc" });

    expect(getHeader("Last edited").querySelector("svg")).toBeNull();
  });

  it("другая страница или порядок — выбор пуст, даже если выбранный документ снова на экране; тот же список после refresh — выбор остаётся", () => {
    const items = makeItems("owned");
    const renderList = (
      documents: DocumentListItem[],
      query: DocumentsQuery,
      page: number,
    ): ReactElement => (
      <DocumentActionsProvider path="/?view=table">
        <DocumentsColumnsProvider hiddenColumns={["created"]}>
          <DocumentsTable
            tab="owned"
            documents={documents}
            owner={{ initials: "GH", tone: AvatarTone.DARK }}
            query={query}
            page={page}
          />
        </DocumentsColumnsProvider>
      </DocumentActionsProvider>
    );
    const { rerender } = render(renderList(items, {}, 2));

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    ).toBeChecked();

    // router.refresh: тот же адрес, новый массив — выбор остаётся.
    rerender(renderList([...items], {}, 2));
    expect(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    ).toBeChecked();

    // Сортировка со страницы 2: первая страница в новом порядке снова
    // содержит Document 3.
    rerender(renderList([...items].reverse(), { sort: "title-desc" }, 1));
    expect(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    ).not.toBeChecked();
    expect(screen.queryByRole("status")).toHaveTextContent("");

    // Другая страница того же порядка.
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    );
    rerender(renderList([...items], { sort: "title-desc" }, 2));
    expect(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    ).not.toBeChecked();
  });

  it("Trash: Deleted переключает направление, Name сортирует по названию", () => {
    renderTable("trashed");

    fireEvent.click(screen.getByRole("button", { name: "Deleted" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?tab=trashed&view=table&sort=deleted-asc",
      { scroll: false },
    );

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?tab=trashed&view=table&sort=title-asc",
      { scroll: false },
    );
  });

  it("фокус остаётся на кнопке заголовка после клика", () => {
    renderTable();

    const button = screen.getByRole("button", { name: "Name" });

    button.focus();
    fireEvent.click(button);

    expect(button).toHaveFocus();
  });
});

describe("DocumentsTable: колонки (document-filters/05)", () => {
  // Ячейки строки по порядку, без выбора и меню.
  const getRowTexts = (title: string): (string | null)[] => {
    const row = screen.getByRole("link", { name: title }).closest("tr");

    expect(row).not.toBeNull();

    return within(row ?? document.body)
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  };

  it("по умолчанию Created нет ни в шапке, ни в строках", () => {
    renderTable();

    expect(getHeaderNames()).toEqual([
      "",
      "Name",
      "Owner",
      "Versions",
      "Last edited",
      "Actions",
    ]);
    expect(screen.queryByText("1 Sep")).toBeNull();
  });

  it("ничего не скрыто — Created между Versions и Last edited, с меткой и сортировкой по клику", () => {
    renderTable("owned", {}, []);

    expect(getHeaderNames()).toEqual([
      "",
      "Name",
      "Owner",
      "Versions",
      "Created",
      "Last edited",
      "Actions",
    ]);
    expect(getRowTexts("Document 1")).toEqual([
      "",
      "Document 1",
      "GHYou",
      "1",
      "1 Sep",
      "1 hours ago · You",
      "",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Created" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?view=table&sort=created-desc",
      { scroll: false },
    );
  });

  it("sort=created-asc и Created видна — aria-sort ascending на ней; второй клик — created-desc", () => {
    renderTable("owned", { sort: "created-asc" }, []);

    expect(getSorted()).toEqual([["Created", "ascending"]]);

    fireEvent.click(screen.getByRole("button", { name: "Created" }));
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?view=table&sort=created-desc",
      { scroll: false },
    );
  });

  it.each([
    [["versions"], ["", "Name", "Owner", "Created", "Last edited", "Actions"]],
    [["edited"], ["", "Name", "Owner", "Versions", "Created", "Actions"]],
    [
      ["owner", "versions", "created", "edited"],
      ["", "Name", "Actions"],
    ],
  ] as const)(
    "скрыты %j — шапка %j, строки без тех же ячеек",
    (hidden, headers) => {
      renderTable("owned", {}, hidden);

      expect(getHeaderNames()).toEqual(headers);
      expect(getRowTexts("Document 2")).toHaveLength(headers.length);
    },
  );

  it("скрыта колонка текущей сортировки — aria-sort нет ни на одном заголовке, порядок списка тот же", () => {
    renderTable("owned", { sort: "edited-asc" }, ["edited"]);

    expect(getSorted()).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("Owner не сортирует: в её заголовке нет кнопки и aria-sort", () => {
    renderTable();

    const owner = getHeader("Owner");

    expect(within(owner).queryByRole("button")).toBeNull();
    expect(owner).not.toHaveAttribute("aria-sort");
  });

  it("Owner видна без cookie; скрыта cookie owner — ни в шапке, ни в строках", () => {
    renderTable("owned", {}, ["owner", "created"]);

    expect(getHeaderNames()).toEqual([
      "",
      "Name",
      "Versions",
      "Last edited",
      "Actions",
    ]);
    expect(getRowTexts("Document 2")).toEqual([
      "",
      "Document 2Shared",
      "2",
      "2 hours ago",
      "",
    ]);
    expect(screen.queryByText("You")).toBeNull();
    expect(screen.queryByText("ada@example.com")).toBeNull();
  });

  it.each(["archived", "trashed"] as const)(
    "%s: колонки Owner нет, даже без cookie",
    (tab) => {
      renderTable(tab, {}, []);

      expect(getHeaderNames()).not.toContain("Owner");
    },
  );

  it("Trash: скрыта edited — нет колонки Deleted и подписи об удалении навсегда", () => {
    renderTable("trashed", {}, ["edited"]);

    expect(getHeaderNames()).toEqual([
      "",
      "Name",
      "Versions",
      "Created",
      "Actions",
    ]);
    expect(screen.queryByText("in 29 days")).toBeNull();
  });

  it.each([
    // Выбор 29 + Name не уже 160 + видимые колонки (+ Actions 52).
    ["owned", ["created"], 29 + 160 + 270 + 90 + 170 + 52],
    ["owned", ["owner", "created"], 29 + 160 + 90 + 170 + 52],
    ["trashed", [], 29 + 160 + 90 + 120 + 200 + 52],
    ["owned", [], 29 + 160 + 270 + 90 + 120 + 170 + 52],
    ["archived", ["versions", "created", "edited"], 29 + 160 + 52],
  ] as const)(
    "%s, скрыты %j — min-width таблицы %ipx: при узком окне она прокручивается, а не режет колонки",
    (tab, hidden, width) => {
      renderTable(tab, {}, hidden);

      expect(screen.getByRole("table")).toHaveStyle({
        minWidth: `${String(width)}px`,
      });
    },
  );
});

describe("DocumentsTable: колонка Owner и бейдж Shared (ADR-0013, решение 4)", () => {
  const getRow = (title: string): HTMLElement => {
    const row = screen.getByRole("link", { name: title }).closest("tr");

    expect(row).not.toBeNull();

    return row ?? document.body;
  };

  const getOwnerCell = (title: string): HTMLElement => {
    const cell = within(getRow(title)).getAllByRole("cell")[2];

    expect(cell).toBeDefined();

    return cell ?? document.body;
  };

  it("своя строка — аватар пользователя и «You»", () => {
    renderTable();

    const cell = getOwnerCell("Document 1");

    expect(within(cell).getByText("GH")).toBeVisible();
    expect(within(cell).getByText("You")).toBeVisible();
    expect(cell).toHaveAccessibleName("You");
  });

  it("чужая строка — инициалы владельца, email и роль; screen reader слышит и имя", () => {
    renderTable();

    const cell = getOwnerCell("Document 2");

    expect(within(cell).getByText("AL")).toBeVisible();
    expect(within(cell).getByText("ada@example.com")).toBeVisible();
    expect(within(cell).getByText("Can edit")).toBeVisible();
    expect(within(cell).queryByText("GH")).toBeNull();
    expect(cell).toHaveAccessibleName(
      "Shared by Ada Lovelace, ada@example.com, Can edit",
    );
  });

  it("бейдж «Shared» — у чужой строки после названия, вне ссылки; у своей нет", () => {
    renderTable();

    const link = screen.getByRole("link", { name: "Document 2" });
    const badge = within(getRow("Document 2")).getByText("Shared");

    expect(link).toHaveAccessibleName("Document 2");
    expect(link).not.toContainElement(badge);
    expect(badge.closest("td")).toBe(link.closest("td"));
    expect(badge).not.toHaveAttribute("aria-hidden");
    expect(within(getRow("Document 1")).queryByText("Shared")).toBeNull();
    expect(within(getRow("Document 3")).queryByText("Shared")).toBeNull();
  });

  it("бейдж «Shared» остаётся, когда колонка Owner скрыта", () => {
    renderTable("owned", {}, ["owner"]);

    expect(within(getRow("Document 2")).getByText("Shared")).toBeVisible();
  });

  it("выбранная строка: кольцо аватаров — цвета выбранной строки", () => {
    renderTable();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Document 1" }),
    );

    expect(
      getOwnerCell("Document 1").querySelector("[data-slot=avatar-group]"),
    ).toHaveClass("*:data-[slot=avatar]:ring-row-selected");
    expect(
      getOwnerCell("Document 3").querySelector("[data-slot=avatar-group]"),
    ).not.toHaveClass("*:data-[slot=avatar]:ring-row-selected");
  });
});

describe("DocumentsTable: действия только над своими строками (ADR-0013, решение 5)", () => {
  const getRow = (title: string): HTMLElement => {
    const row = screen.getByRole("link", { name: title }).closest("tr");

    expect(row).not.toBeNull();

    return row ?? document.body;
  };

  const getSelectAll = (): HTMLElement => {
    return screen.getByRole("checkbox", { name: "Select all documents" });
  };

  // Страница только из документов, которыми поделились с пользователем.
  const makeSharedItems = (): DocumentListItem[] => {
    return makeItems("owned").map((item) => ({
      ...item,
      sharing: {
        ownerEmail: "ada@example.com",
        ownerFullName: "Ada Lovelace",
        role: "viewer",
      },
    }));
  };

  it("чужая строка — без флажка и без «…», ячейки на месте; своя — с обоими", () => {
    renderTable();

    const shared = getRow("Document 2");
    const own = getRow("Document 1");

    expect(within(shared).queryByRole("checkbox")).toBeNull();
    expect(within(shared).queryByRole("button")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "More options for Document 2" }),
    ).toBeNull();
    expect(within(shared).getAllByRole("cell")).toHaveLength(
      within(own).getAllByRole("cell").length,
    );
    expect(
      within(own).getByRole("checkbox", { name: "Select Document 1" }),
    ).toBeVisible();
    expect(
      within(own).getByRole("button", { name: "More options for Document 1" }),
    ).toBeVisible();
    expect(
      within(getRow("Document 3")).getByRole("checkbox", {
        name: "Select Document 3",
      }),
    ).toBeVisible();
  });

  it("«Select all» выбирает только свои строки: «2 selected», повторный клик снимает обе", () => {
    renderTable();

    fireEvent.click(getSelectAll());

    expect(getSelectAll()).toHaveAttribute("data-state", "checked");
    expect(screen.getByRole("status")).toHaveTextContent("2 selected");
    expect(
      screen.getByRole("checkbox", { name: "Select Document 1" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    ).toBeChecked();
    expect(getRow("Document 2")).not.toHaveAttribute("data-state");

    fireEvent.click(getSelectAll());

    expect(getSelectAll()).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(
      screen.queryByRole("group", { name: "Selected documents" }),
    ).toBeNull();
  });

  it("«Select all» по своим строкам: одна из двух — минус, обе — галочка", () => {
    renderTable();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Document 1" }),
    );

    expect(getSelectAll()).toHaveAttribute("data-state", "indeterminate");

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Document 3" }),
    );

    expect(getSelectAll()).toHaveAttribute("data-state", "checked");
  });

  it("страница только из чужих строк: «Select all» disabled, клик ничего не выбирает, панели нет", () => {
    renderTable("owned", {}, ["created"], makeSharedItems());

    const selectAll = getSelectAll();

    expect(selectAll).toBeDisabled();
    expect(selectAll).toHaveAttribute("data-state", "unchecked");
    expect(screen.getAllByRole("checkbox")).toEqual([selectAll]);
    expect(
      screen.queryByRole("button", { name: /^More options for / }),
    ).toBeNull();
    // Колонка действий остаётся: шапка не меняется от страницы к странице.
    expect(getHeaderNames()).toContain("Actions");

    fireEvent.click(selectAll);

    expect(selectAll).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(
      screen.queryByRole("group", { name: "Selected documents" }),
    ).toBeNull();
  });

  it("Move to Trash из панели выбора шлёт только id своих строк", async () => {
    vi.mocked(documentsTrashAction).mockResolvedValue({ status: "success" });
    renderTable();

    fireEvent.click(getSelectAll());
    fireEvent.click(
      within(
        screen.getByRole("group", { name: "Selected documents" }),
      ).getByRole("button", { name: "Move to Trash" }),
    );

    await waitFor(() => {
      expect(documentsTrashAction).toHaveBeenCalledExactlyOnceWith(
        [
          "00000000-0000-4000-8000-000000000001",
          "00000000-0000-4000-8000-000000000003",
        ],
        "/?view=table",
      );
    });
  });
});
