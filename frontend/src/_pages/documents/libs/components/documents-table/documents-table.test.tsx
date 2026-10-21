import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type DocumentListItem,
  type DocumentsQuery,
  type DocumentsTab,
} from "../../types/types";
import { DocumentActionsProvider } from "../document-actions-provider/document-actions-provider";
import { DocumentsTable } from "./documents-table";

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

const makeItems = (tab: DocumentsTab): DocumentListItem[] => {
  return [1, 2, 3].map((index) => ({
    id: `00000000-0000-4000-8000-00000000000${String(index)}`,
    title: `Document ${String(index)}`,
    excerpt: "",
    version: index,
    href: `/documents/${String(index)}`,
    editedLabel: `${String(index)} hours ago`,
    sharing: null,
    trash:
      tab === "trashed"
        ? { deletedLabel: "Deleted 1 day ago", purgeLabel: "in 29 days" }
        : null,
  }));
};

const renderTable = (
  tab: DocumentsTab = "owned",
  query: DocumentsQuery = {},
): void => {
  render(
    <DocumentActionsProvider path="/?view=table">
      <DocumentsTable tab={tab} documents={makeItems(tab)} query={query} />
    </DocumentActionsProvider>,
  );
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

  it("Shared with me: Shared by не сортируется", () => {
    renderTable("shared");

    expect(within(getHeader("Shared by")).queryByRole("button")).toBeNull();
  });

  it.each([
    ["title-asc", [["Name", "ascending"]]],
    ["title-desc", [["Name", "descending"]]],
    ["edited-asc", [["Last edited", "ascending"]]],
    // Created без колонки (её добавит тикет 05): ни один заголовок не помечен.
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
