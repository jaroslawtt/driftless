import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DocumentsColumn, type DocumentsTab } from "../../types/types";
import { DocumentsColumnsProvider } from "../documents-columns-provider/documents-columns-provider";
import { DocumentsColumnsMenu } from "./documents-columns-menu";

// Записи в document.cookie: шпион пропускает их в jsdom, провайдер читает
// выбор оттуда.
let cookieSetter = vi.spyOn(document, "cookie", "set");

beforeEach(() => {
  cookieSetter = vi.spyOn(document, "cookie", "set");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.cookie = "documents-hidden-columns=; Path=/; Max-Age=0";
});

const renderMenu = (
  tab: DocumentsTab = "all",
  hiddenColumns: readonly DocumentsColumn[] = ["created"],
): HTMLElement => {
  // Cookie браузера та же, что прочитал сервер.
  document.cookie = `documents-hidden-columns=${hiddenColumns.join("%2C")}; Path=/`;
  cookieSetter.mockClear();
  render(
    <DocumentsColumnsProvider hiddenColumns={hiddenColumns}>
      <DocumentsColumnsMenu tab={tab} className="" />
    </DocumentsColumnsProvider>,
  );

  return screen.getByRole("button", { name: "Columns" });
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

  return await screen.findByRole("menu", { name: "Columns" });
};

const getItems = (menu: HTMLElement): [string | null, string | null][] => {
  return within(menu)
    .getAllByRole("menuitemcheckbox")
    .map((item) => [item.textContent, item.getAttribute("aria-checked")]);
};

const getCookieValues = (): string[] => {
  return cookieSetter.mock.calls.map(([cookie]) => {
    return String(cookie).split(";")[0] ?? "";
  });
};

describe("DocumentsColumnsMenu (document-filters/05)", () => {
  it("кнопка Columns — меню, не aria-disabled", () => {
    const trigger = renderMenu();

    expect(trigger).not.toHaveAttribute("aria-disabled");
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  });

  it("All documents: Owner, Versions, Created, Last edited; Created не отмечена; Name, выбора и Actions в меню нет", async () => {
    const menu = await openMenu(renderMenu());

    expect(getItems(menu)).toEqual([
      ["Owner", "true"],
      ["Access", "true"],
      ["Space", "true"],
      ["Versions", "true"],
      ["Created", "false"],
      ["Last edited", "true"],
    ]);
    expect(within(menu).queryByText("Name")).toBeNull();
    expect(within(menu).queryByText(/Shared by|Actions|Select/)).toBeNull();
  });

  it("Owner: клик пишет owner в cookie, второй — убирает", async () => {
    const menu = await openMenu(renderMenu());

    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Owner" }),
    );
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "Owner" }),
    ).toHaveAttribute("aria-checked", "false");
    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Owner" }),
    );

    expect(getCookieValues()).toEqual([
      "documents-hidden-columns=owner%2Ccreated",
      "documents-hidden-columns=created",
    ]);
  });

  it("Access: клик пишет access в cookie, рядом с Created; owner остаётся отмеченной", async () => {
    const menu = await openMenu(renderMenu());

    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Access" }),
    );
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "Access" }),
    ).toHaveAttribute("aria-checked", "false");
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "Owner" }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Owner" }),
    );

    expect(getCookieValues()).toEqual([
      "documents-hidden-columns=access%2Ccreated",
      "documents-hidden-columns=owner%2Caccess%2Ccreated",
    ]);
  });

  it.each(["archived", "trashed"] as const)(
    "%s: без Access — роль есть только у общих документов",
    async (tab) => {
      const menu = await openMenu(renderMenu(tab, []));

      expect(
        within(menu).queryByRole("menuitemcheckbox", { name: "Access" }),
      ).toBeNull();
    },
  );

  it("Archive: без Owner — там только свои документы", async () => {
    const menu = await openMenu(renderMenu("archived", []));

    expect(getItems(menu)).toEqual([
      ["Versions", "true"],
      ["Created", "true"],
      ["Last edited", "true"],
    ]);
  });

  it("Trash: Deleted вместо Last edited, без Owner", async () => {
    const menu = await openMenu(renderMenu("trashed", ["edited"]));

    expect(getItems(menu)).toEqual([
      ["Versions", "true"],
      ["Created", "true"],
      ["Deleted", "false"],
    ]);
  });

  it("клик снимает флажок, пишет cookie и оставляет меню открытым; второй клик возвращает", async () => {
    const menu = await openMenu(renderMenu());

    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Versions" }),
    );

    expect(screen.getByRole("menu", { name: "Columns" })).toBeVisible();
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "Versions" }),
    ).toHaveAttribute("aria-checked", "false");

    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Created" }),
    );
    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Versions" }),
    );

    expect(getCookieValues()).toEqual([
      "documents-hidden-columns=versions%2Ccreated",
      "documents-hidden-columns=versions",
      "documents-hidden-columns=",
    ]);
    expect(getItems(menu)).toEqual([
      ["Owner", "true"],
      ["Access", "true"],
      ["Space", "true"],
      ["Versions", "true"],
      ["Created", "true"],
      ["Last edited", "true"],
    ]);
  });

  it("на Archive скрытая Owner из cookie сохраняется при записи", async () => {
    const menu = await openMenu(renderMenu("archived", ["owner", "created"]));

    fireEvent.click(
      within(menu).getByRole("menuitemcheckbox", { name: "Created" }),
    );

    expect(getCookieValues()).toEqual(["documents-hidden-columns=owner"]);
  });

  it("клавиатура: стрелки ведут по флажкам, Space и Enter переключают, меню остаётся; Escape закрывает и возвращает фокус на кнопку", async () => {
    const trigger = renderMenu();
    const menu = await openMenu(trigger, "ArrowDown");
    const owner = within(menu).getByRole("menuitemcheckbox", {
      name: "Owner",
    });

    await waitFor(() => {
      expect(owner).toHaveFocus();
    });

    fireEvent.keyDown(owner, { key: "ArrowDown" });

    const access = within(menu).getByRole("menuitemcheckbox", {
      name: "Access",
    });

    await waitFor(() => {
      expect(access).toHaveFocus();
    });

    fireEvent.keyDown(access, { key: "ArrowDown" });

    const space = within(menu).getByRole("menuitemcheckbox", {
      name: "Space",
    });

    await waitFor(() => {
      expect(space).toHaveFocus();
    });

    fireEvent.keyDown(space, { key: "ArrowDown" });

    const versions = within(menu).getByRole("menuitemcheckbox", {
      name: "Versions",
    });

    await waitFor(() => {
      expect(versions).toHaveFocus();
    });

    fireEvent.keyDown(versions, { key: "ArrowDown" });

    const created = within(menu).getByRole("menuitemcheckbox", {
      name: "Created",
    });

    await waitFor(() => {
      expect(created).toHaveFocus();
    });

    fireEvent.keyDown(created, { key: " " });
    expect(created).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menu", { name: "Columns" })).toBeVisible();

    fireEvent.keyDown(created, { key: "Enter" });
    expect(created).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menu", { name: "Columns" })).toBeVisible();

    fireEvent.keyDown(created, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
      expect(trigger).toHaveFocus();
    });
    expect(getCookieValues()).toEqual([
      "documents-hidden-columns=",
      "documents-hidden-columns=created",
    ]);
  });
});
