import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { startTransition } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { type DocumentsPageSize, type DocumentsQuery } from "../../types/types";
import { DocumentsPageSizeSelect } from "./documents-page-size-select";

const router = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: vi.fn(() => router) }));

// jsdom has no pointer capture or scrolling, which Radix Select calls.
beforeAll(() => {
  Element.prototype.hasPointerCapture = (): boolean => false;
  Element.prototype.releasePointerCapture = (): void => undefined;
  Element.prototype.scrollIntoView = (): void => undefined;
});

// jsdom keeps no Secure cookie on http://localhost, so the test checks the
// strings the code assigns to document.cookie.
let cookieSetter = vi.fn<(value: string) => void>();

beforeEach(() => {
  cookieSetter = vi.fn<(value: string) => void>();
  vi.spyOn(document, "cookie", "set").mockImplementation(cookieSetter);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  router.replace.mockReset();
  router.refresh.mockReset();
});

type Options = {
  page?: number;
  pageSize?: DocumentsPageSize;
  query?: DocumentsQuery;
  tab?: "all" | "archived" | "trashed";
};

const renderSelect = ({
  page = 1,
  pageSize = 10,
  query = {},
  tab = "all",
}: Options = {}): HTMLElement => {
  render(
    <DocumentsPageSizeSelect
      tab={tab}
      query={query}
      page={page}
      pageSize={pageSize}
    />,
  );

  return screen.getByRole("combobox", { name: "Rows per page" });
};

// Opened by a click without a mouse pointer (a tap, a screen reader): after
// one select was opened with Enter, jsdom no longer opened the next one by
// a key.
const choose = async (trigger: HTMLElement, label: string): Promise<void> => {
  fireEvent.click(trigger);
  fireEvent.keyDown(await screen.findByRole("option", { name: label }), {
    key: "Enter",
  });
};

describe("DocumentsPageSizeSelect", () => {
  it("is named by its label and shows the page's size", () => {
    const trigger = renderSelect({ pageSize: 25 });

    expect(trigger).toHaveTextContent("25");
  });

  it("offers 10, 25 and 50", async () => {
    const trigger = renderSelect();

    fireEvent.click(trigger);

    expect(
      (await screen.findAllByRole("option")).map(
        (option) => option.textContent,
      ),
    ).toEqual(["10", "25", "50"]);

    // Closed again by the size on screen, which changes nothing.
    fireEvent.keyDown(screen.getByRole("option", { name: "10" }), {
      key: "Enter",
    });

    expect(router.replace).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("writes the cookie and replaces the URL with itself when the first row stays on that page", async () => {
    const trigger = renderSelect({ page: 1, pageSize: 10 });

    await choose(trigger, "25");

    expect(cookieSetter).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^documents-page-size=25; Path=\/;/),
    );
    // A navigation to the same URL reads the page again; never a refresh.
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/?view=table", {
      scroll: false,
    });
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("moves to the page that holds the first row on screen, filters, search and order kept", async () => {
    // Page 4 at 10 starts with row 31, on page 2 at 25 (rows 26–50).
    const trigger = renderSelect({
      tab: "archived",
      page: 4,
      pageSize: 10,
      query: { q: "plan", edited: "7d", sort: "title-asc" },
    });

    await choose(trigger, "25");

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?tab=archived&view=table&q=plan&edited=7d&sort=title-asc&page=2",
      { scroll: false },
    );
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("leaves page 1 out of the URL", async () => {
    // Page 2 at 25 starts with row 26, on page 1 at 50.
    const trigger = renderSelect({ page: 2, pageSize: 25 });

    await choose(trigger, "50");

    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/?view=table", {
      scroll: false,
    });
  });

  it("a smaller size moves forward: page 3 at 25 is page 6 at 10", async () => {
    const trigger = renderSelect({ page: 3, pageSize: 25 });

    await choose(trigger, "10");

    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      "/?view=table&page=6",
      { scroll: false },
    );
  });

  it("a second choice before the first list arrives is another navigation, counted from the list on screen", async () => {
    // Page 4 at 10 (row 31): 25 asks for page 2; 10, still over the same
    // list, asks for page 4 again — a navigation that replaces the pending
    // one, so the screen ends on rows 31–40.
    // As Next's router does, the navigation holds the transition until its
    // list lands, which here is never: the select keeps showing 25.
    router.replace.mockImplementation(() => {
      startTransition(() => new Promise<void>(() => undefined));
    });
    const trigger = renderSelect({ page: 4, pageSize: 10 });

    await choose(trigger, "25");
    expect(trigger).toHaveTextContent("25");
    await choose(trigger, "10");

    expect(router.replace.mock.calls).toEqual([
      ["/?view=table&page=2", { scroll: false }],
      ["/?view=table&page=4", { scroll: false }],
    ]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("a second choice that needs the pending page navigates to it again", async () => {
    // Page 3 at 10 (row 21): 25 and then 50 both need page 1.
    const trigger = renderSelect({ page: 3, pageSize: 10 });

    await choose(trigger, "25");
    await choose(trigger, "50");

    expect(router.replace.mock.calls).toEqual([
      ["/?view=table", { scroll: false }],
      ["/?view=table", { scroll: false }],
    ]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("opens from the keyboard and chooses with Enter", async () => {
    const trigger = renderSelect({ page: 1, pageSize: 10 });

    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "50" }), {
      key: "Enter",
    });

    expect(cookieSetter).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^documents-page-size=50; /),
    );
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/?view=table", {
      scroll: false,
    });
  });

  it("the size on screen chosen again does nothing", async () => {
    const trigger = renderSelect({ page: 2, pageSize: 25 });

    await choose(trigger, "25");

    expect(cookieSetter).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
