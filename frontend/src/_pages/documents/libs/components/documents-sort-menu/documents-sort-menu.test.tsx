import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type DocumentsQuery,
  type DocumentsTab,
  type DocumentsView,
} from "../../types/types";
import { DocumentsSortMenu } from "./documents-sort-menu";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: vi.fn(() => router) }));

type Options = {
  tab?: DocumentsTab;
  view?: DocumentsView;
  query?: DocumentsQuery;
};

const renderMenu = ({
  tab = "all",
  view = "cards",
  query = {},
}: Options = {}): HTMLElement => {
  render(
    <DocumentsSortMenu tab={tab} view={view} query={query} className="" />,
  );

  return screen.getByRole("button", { name: /^Sort by/ });
};

// Radix открывает меню с клавиатуры (Enter, Space, ArrowDown) на фокусе.
const openMenu = async (
  trigger: HTMLElement,
  key = "Enter",
): Promise<HTMLElement> => {
  act(() => {
    trigger.focus();
  });
  fireEvent.keyDown(trigger, { key });

  return await screen.findByRole("menu", { name: /^Sort by/ });
};

const getItems = (menu: HTMLElement, group: string): (string | null)[] => {
  return within(within(menu).getByRole("group", { name: group }))
    .getAllByRole("menuitemradio")
    .map((item) => item.textContent);
};

const getChecked = (menu: HTMLElement): (string | null)[] => {
  return within(menu)
    .getAllByRole("menuitemradio")
    .filter((item) => item.getAttribute("aria-checked") === "true")
    .map((item) => item.textContent);
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DocumentsSortMenu (document-filters/03)", () => {
  it("обычная вкладка: Last edited / Created / Title, без Deleted; отмечен порядок по умолчанию", async () => {
    const trigger = renderMenu();

    expect(trigger).toHaveTextContent("Last edited");
    expect(trigger).toHaveAccessibleName("Sort by Last edited");

    const menu = await openMenu(trigger);

    expect(getItems(menu, "Sort by")).toEqual([
      "Last edited",
      "Created",
      "Title",
    ]);
    expect(getItems(menu, "Order")).toEqual(["Newest first", "Oldest first"]);
    expect(getChecked(menu)).toEqual(["Last edited", "Newest first"]);
  });

  it("Trash: первым Deleted, он и отмечен по умолчанию", async () => {
    const trigger = renderMenu({ tab: "trashed" });

    expect(trigger).toHaveAccessibleName("Sort by Deleted");

    const menu = await openMenu(trigger);

    expect(getItems(menu, "Sort by")).toEqual([
      "Deleted",
      "Last edited",
      "Created",
      "Title",
    ]);
    expect(getChecked(menu)).toEqual(["Deleted", "Newest first"]);
  });

  it.each([
    ["created-desc", "Created", ["Created", "Newest first"]],
    ["created-asc", "Created, oldest first", ["Created", "Oldest first"]],
    ["title-asc", "Title A–Z", ["Title", "A–Z"]],
    ["title-desc", "Title Z–A", ["Title", "Z–A"]],
    [
      "edited-asc",
      "Last edited, oldest first",
      ["Last edited", "Oldest first"],
    ],
  ] as const)(
    "sort=%s — подпись кнопки «%s», отмечен текущий порядок",
    async (sort, label, checked) => {
      const trigger = renderMenu({ query: { sort } });

      expect(trigger).toHaveTextContent(label);

      const menu = await openMenu(trigger);

      expect(getChecked(menu)).toEqual(checked);
    },
  );

  it("Title: направления A–Z и Z–A", async () => {
    const menu = await openMenu(renderMenu({ query: { sort: "title-asc" } }));

    expect(getItems(menu, "Order")).toEqual(["A–Z", "Z–A"]);
  });

  it("выбор ключа — router.replace с sort, без page, с фильтрами; направление по умолчанию у ключа", async () => {
    const menu = await openMenu(
      renderMenu({
        view: "table",
        query: { q: "draft", title: "plan", sort: "created-asc" },
      }),
    );

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Title" }));

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?view=table&q=draft&title=plan&sort=title-asc",
      { scroll: false },
    );
  });

  it("выбор направления сохраняет ключ", async () => {
    const menu = await openMenu(
      renderMenu({ query: { sort: "created-desc" } }),
    );

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Oldest first" }),
    );

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?sort=created-asc",
      { scroll: false },
    );
  });

  it("выбор порядка по умолчанию убирает sort из адреса", async () => {
    const menu = await openMenu(
      renderMenu({
        tab: "archived",
        query: { title: "plan", sort: "title-asc" },
      }),
    );

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Last edited" }),
    );

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?tab=archived&title=plan",
      { scroll: false },
    );
  });

  it("Trash: Deleted по умолчанию не пишется, Last edited пишется", async () => {
    const trigger = renderMenu({
      tab: "trashed",
      query: { sort: "title-asc" },
    });
    let menu = await openMenu(trigger);

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Deleted" }),
    );
    expect(router.replace).toHaveBeenLastCalledWith("/?tab=trashed", {
      scroll: false,
    });

    menu = await openMenu(trigger);
    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Last edited" }),
    );
    expect(router.replace).toHaveBeenLastCalledWith(
      "/?tab=trashed&sort=edited-desc",
      { scroll: false },
    );
  });

  it.each([
    ["all", "title-desc", "Title"],
    ["all", "edited-asc", "Last edited"],
    ["trashed", "deleted-asc", "Deleted"],
  ] as const)(
    "%s, sort=%s: повторный выбор отмеченного ключа «%s» не сбрасывает направление",
    async (tab, sort, key) => {
      const menu = await openMenu(renderMenu({ tab, query: { sort } }));

      fireEvent.click(within(menu).getByRole("menuitemradio", { name: key }));
      expect(router.replace).not.toHaveBeenCalled();
    },
  );

  it("выбор отмеченного направления ничего не меняет", async () => {
    const menu = await openMenu(renderMenu({ query: { sort: "created-asc" } }));

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Oldest first" }),
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("выбор текущего значения ничего не меняет", async () => {
    const menu = await openMenu(renderMenu({ query: { sort: "title-asc" } }));

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Title" }));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("клавиатура: ArrowDown открывает и ведёт по пунктам, Enter выбирает, фокус возвращается на кнопку", async () => {
    const trigger = renderMenu();
    const menu = await openMenu(trigger, "ArrowDown");
    const [first, second] = within(menu).getAllByRole("menuitemradio");

    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) {
      return;
    }

    await waitFor(() => {
      expect(first).toHaveFocus();
    });
    fireEvent.keyDown(first, { key: "ArrowDown" });
    // Radix переводит фокус по стрелке задачей позже.
    await waitFor(() => {
      expect(second).toHaveFocus();
    });
    expect(second).toHaveTextContent("Created");

    fireEvent.keyDown(second, { key: "Enter" });

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?sort=created-desc",
      {
        scroll: false,
      },
    );
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("Escape закрывает меню без перехода, фокус на кнопке", async () => {
    const trigger = renderMenu();
    const menu = await openMenu(trigger);

    fireEvent.keyDown(menu, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("with q: Relevance first and checked by default, no Order group; without q it is not offered", async () => {
    const trigger = renderMenu({ query: { q: "plan" } });

    expect(trigger).toHaveTextContent("Relevance");
    expect(trigger).toHaveAccessibleName("Sort by Relevance");

    const menu = await openMenu(trigger);

    expect(getItems(menu, "Sort by")).toEqual([
      "Relevance",
      "Last edited",
      "Created",
      "Title",
    ]);
    expect(getChecked(menu)).toEqual(["Relevance"]);
    expect(
      within(menu).queryByRole("group", { name: "Order" }),
    ).not.toBeInTheDocument();
  });

  it("with q on Trash: Relevance, then Deleted", async () => {
    const menu = await openMenu(
      renderMenu({ tab: "trashed", query: { q: "plan" } }),
    );

    expect(getItems(menu, "Sort by")).toEqual([
      "Relevance",
      "Deleted",
      "Last edited",
      "Created",
      "Title",
    ]);
  });

  it("with q, choosing Last edited writes sort=edited-desc; choosing Relevance again drops it", async () => {
    const menu = await openMenu(renderMenu({ query: { q: "plan" } }));

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Last edited" }),
    );

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(
        "/?q=plan&sort=edited-desc",
        { scroll: false },
      );
    });

    cleanup();
    vi.clearAllMocks();

    const next = await openMenu(
      renderMenu({ query: { q: "plan", sort: "edited-desc" } }),
    );

    expect(getChecked(next)).toEqual(["Last edited", "Newest first"]);
    fireEvent.click(
      within(next).getByRole("menuitemradio", { name: "Relevance" }),
    );

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledExactlyOnceWith("/?q=plan", {
        scroll: false,
      });
    });
  });
});
