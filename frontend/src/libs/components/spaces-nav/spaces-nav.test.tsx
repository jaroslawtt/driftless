import { type SpaceDto } from "@shared/index";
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
import { SpacesNav } from "./spaces-nav";
import {
  spaceCreateAction,
  spaceDeleteAction,
  spaceFolderCreateAction,
  spaceFolderDeleteAction,
  spaceFolderRenameAction,
  spaceRenameAction,
  spaceSharingGetAction,
} from "~/packages/spaces/spaces";

const router = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: vi.fn(() => router) }));

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
);

vi.mock("sonner", () => ({ toast }));

vi.mock("~/packages/spaces/spaces", () => ({
  spaceCreateAction: vi.fn(),
  spaceDeleteAction: vi.fn(),
  spaceFolderCreateAction: vi.fn(),
  spaceFolderDeleteAction: vi.fn(),
  spaceFolderRenameAction: vi.fn(),
  spaceRenameAction: vi.fn(),
  spaceSharingGetAction: vi.fn(),
  spaceShareLinkUpdateAction: vi.fn(),
  spaceShareLinkDeleteAction: vi.fn(),
  spaceShareLinkRegenerateAction: vi.fn(),
  spaceMemberUpdateAction: vi.fn(),
  spaceMemberDeleteAction: vi.fn(),
}));

const NOW = "2026-11-15T10:00:00.000Z";
const folder = (id: string, name: string) => ({
  id,
  name,
  createdAt: NOW,
  updatedAt: NOW,
});

const PLANS: SpaceDto = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Plans",
  createdAt: NOW,
  updatedAt: NOW,
  access: "owner",
  owner: { fullName: "Ada Lovelace" },
  folders: [
    folder("21111111-1111-4111-8111-111111111111", "Q4"),
    folder("22222222-1111-4111-8111-111111111111", "Roadmap"),
  ],
};
const NOTES: SpaceDto = {
  id: "33333333-1111-4111-8111-111111111111",
  name: "Notes",
  createdAt: NOW,
  updatedAt: NOW,
  access: "owner",
  owner: { fullName: "Ada Lovelace" },
  folders: [],
};
const SPACES = [PLANS, NOTES];
const Q4 = PLANS.folders[0] as SpaceDto["folders"][number];

const renderNav = (
  properties: Partial<Parameters<typeof SpacesNav>[0]> = {},
): void => {
  render(
    <SpacesNav spaces={SPACES} current={null} canManage {...properties} />,
  );
};

beforeEach(() => {
  vi.mocked(spaceCreateAction).mockResolvedValue({
    status: "success",
    data: NOTES,
  });
  vi.mocked(spaceRenameAction).mockResolvedValue({
    status: "success",
    data: NOTES,
  });
  vi.mocked(spaceDeleteAction).mockResolvedValue({
    status: "success",
    data: null,
  });
  vi.mocked(spaceFolderCreateAction).mockResolvedValue({
    status: "success",
    data: Q4,
  });
  vi.mocked(spaceFolderRenameAction).mockResolvedValue({
    status: "success",
    data: Q4,
  });
  vi.mocked(spaceFolderDeleteAction).mockResolvedValue({
    status: "success",
    data: null,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const openMenu = async (name: string): Promise<HTMLElement> => {
  const trigger = screen.getByRole("button", { name });

  act(() => {
    trigger.focus();
  });
  fireEvent.keyDown(trigger, { key: "Enter" });

  return await screen.findByRole("menu");
};

const choose = async (menuName: string, item: string): Promise<void> => {
  const menu = await openMenu(menuName);

  fireEvent.click(within(menu).getByRole("menuitem", { name: item }));
};

describe("SpacesNav", () => {
  it("lists the user's own spaces as links under a Spaces navigation", () => {
    renderNav();

    const nav = screen.getByRole("navigation", { name: "Spaces" });

    expect(within(nav).getByRole("link", { name: "Plans" })).toHaveAttribute(
      "href",
      `/?space=${PLANS.id}`,
    );
    expect(within(nav).getByRole("link", { name: "Notes" })).toHaveAttribute(
      "href",
      `/?space=${NOTES.id}`,
    );
  });

  it("says so when there are no spaces", () => {
    renderNav({ spaces: [] });

    expect(screen.getByText("No spaces yet.")).toBeInTheDocument();
  });

  it("a button with aria-expanded opens and closes the folders of a space; a space without folders has none", () => {
    renderNav();

    const toggle = screen.getByRole("button", { name: "Folders in Plans" });

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Q4" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Folders in Notes" }),
    ).toBeNull();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Q4" })).toHaveAttribute(
      "href",
      `/?space=${PLANS.id}&folder=${Q4.id}`,
    );

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Q4" })).toBeNull();
  });

  it("the current space is aria-current and its folders are open", () => {
    renderNav({ current: { spaceId: PLANS.id, folderId: null } });

    expect(screen.getByRole("link", { name: "Plans" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Q4" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("link", { name: "Notes" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("the current folder is aria-current, its space is not", () => {
    renderNav({ current: { spaceId: PLANS.id, folderId: Q4.id } });

    expect(screen.getByRole("link", { name: "Q4" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Plans" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("without canManage it only links: no New space, no menus", () => {
    renderNav({ canManage: false });

    expect(screen.queryByRole("button", { name: "New space" })).toBeNull();
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
  });

  describe("managing", () => {
    it("New space: asks for a name, sends it once, refreshes and toasts", async () => {
      renderNav();

      fireEvent.click(screen.getByRole("button", { name: "New space" }));

      const dialog = await screen.findByRole("dialog", { name: "New space" });
      const create = within(dialog).getByRole("button", { name: "Create" });

      // A blank name is not sent.
      expect(create).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(create);
      expect(spaceCreateAction).not.toHaveBeenCalled();

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "  Ideas " },
      });
      fireEvent.click(create);

      await waitFor(() => {
        expect(spaceCreateAction).toHaveBeenCalledWith("  Ideas ");
      });
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
      expect(toast.success).toHaveBeenCalledWith("Space created");
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
    });

    it("a refusal stays in the dialog and changes nothing", async () => {
      vi.mocked(spaceCreateAction).mockResolvedValue({
        status: "error",
        reason: "space-limit",
        message: "You can have at most 100 spaces",
      });
      renderNav();

      fireEvent.click(screen.getByRole("button", { name: "New space" }));

      const dialog = await screen.findByRole("dialog", { name: "New space" });

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "Ideas" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert")).toHaveTextContent(
          "You can have at most 100 spaces",
        );
      });
      expect(router.refresh).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("rename space, with the current name in the field", async () => {
      renderNav();

      await choose("More options for Plans", "Rename");

      const dialog = await screen.findByRole("dialog", {
        name: "Rename space",
      });

      expect(within(dialog).getByLabelText("Name")).toHaveValue("Plans");

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "Roadmaps" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

      await waitFor(() => {
        expect(spaceRenameAction).toHaveBeenCalledWith(PLANS.id, "Roadmaps");
      });
    });

    it("New folder in a space", async () => {
      renderNav();

      await choose("More options for Notes", "New folder");

      const dialog = await screen.findByRole("dialog", { name: "New folder" });

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "Drafts" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));

      await waitFor(() => {
        expect(spaceFolderCreateAction).toHaveBeenCalledWith(
          NOTES.id,
          "Drafts",
        );
      });
    });

    it("rename folder", async () => {
      renderNav({ current: { spaceId: PLANS.id, folderId: null } });

      await choose("More options for Q4", "Rename");

      const dialog = await screen.findByRole("dialog", {
        name: "Rename folder",
      });

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "Q1" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

      await waitFor(() => {
        expect(spaceFolderRenameAction).toHaveBeenCalledWith(
          PLANS.id,
          Q4.id,
          "Q1",
        );
      });
    });

    it("deleting a space asks first and sends nothing on Cancel", async () => {
      renderNav();

      await choose("More options for Notes", "Delete");

      const dialog = await screen.findByRole("alertdialog", {
        name: "Delete “Notes”?",
      });

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });
      expect(spaceDeleteAction).not.toHaveBeenCalled();
    });

    it("deleting a non-empty space: the server's refusal is explained and nothing changes", async () => {
      vi.mocked(spaceDeleteAction).mockResolvedValue({
        status: "error",
        reason: "space-not-empty",
        message: "Space still holds documents",
      });
      renderNav();

      await choose("More options for Plans", "Delete");

      const dialog = await screen.findByRole("alertdialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert")).toHaveTextContent(
          /still holds documents.*Move them out first/,
        );
      });
      expect(spaceDeleteAction).toHaveBeenCalledWith(PLANS.id);
      expect(router.refresh).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });

    it("deleting the space on screen goes to the Documents screen", async () => {
      renderNav({ current: { spaceId: NOTES.id, folderId: null } });

      await choose("More options for Notes", "Delete");
      fireEvent.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Delete",
        }),
      );

      await waitFor(() => {
        expect(router.push).toHaveBeenCalledWith("/");
      });
      expect(router.refresh).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith("Space deleted");
    });

    it("deleting a folder says its documents go to the space's root; on screen it goes to the space", async () => {
      renderNav({ current: { spaceId: PLANS.id, folderId: Q4.id } });

      await choose("More options for Q4", "Delete");

      const dialog = await screen.findByRole("alertdialog");

      expect(dialog).toHaveTextContent(/documents move to the root of “Plans”/);

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() => {
        expect(spaceFolderDeleteAction).toHaveBeenCalledWith(PLANS.id, Q4.id);
      });
      await waitFor(() => {
        expect(router.push).toHaveBeenCalledWith(`/?space=${PLANS.id}`);
      });
    });

    it("one request at a time: a second submit while the first is out sends nothing", async () => {
      let resolve: (
        value: Awaited<ReturnType<typeof spaceCreateAction>>,
      ) => void = () => undefined;

      vi.mocked(spaceCreateAction).mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      renderNav();

      fireEvent.click(screen.getByRole("button", { name: "New space" }));

      const dialog = await screen.findByRole("dialog", { name: "New space" });

      fireEvent.change(within(dialog).getByLabelText("Name"), {
        target: { value: "Ideas" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Saving…" }));

      expect(spaceCreateAction).toHaveBeenCalledTimes(1);

      resolve({ status: "success", data: NOTES });
      await waitFor(() => {
        expect(router.refresh).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe("a space the user was invited to", () => {
    const INVITED: SpaceDto = {
      ...NOTES,
      id: "44444444-1111-4111-8111-111111111111",
      name: "Grace's plans",
      access: "viewer",
      owner: { fullName: "Grace Hopper" },
      folders: [folder("55555555-1111-4111-8111-111111111111", "Shared Q1")],
    };

    it("is listed with the owner's name in its title and has no management menus", () => {
      renderNav({
        spaces: [PLANS, INVITED],
        current: { spaceId: INVITED.id, folderId: null },
      });

      expect(
        screen.getByRole("link", { name: "Grace's plans" }),
      ).toHaveAttribute("title", "Grace's plans · shared by Grace Hopper");
      expect(
        screen.getByRole("link", { name: "Shared Q1" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: "More options for Grace's plans",
        }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "More options for Shared Q1" }),
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: "More options for Plans" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Plans" })).not.toHaveAttribute(
        "title",
      );
    });
  });

  it("the owner's menu has Share, which opens the dialog and reads the sharing", async () => {
    vi.mocked(spaceSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });
    renderNav();

    await choose("More options for Plans", "Share");

    const dialog = await screen.findByRole("dialog", { name: "Share “Plans”" });

    expect(spaceSharingGetAction).toHaveBeenCalledWith(PLANS.id);
    expect(
      await within(dialog).findByRole("switch", {
        name: "Anyone with the link",
      }),
    ).toBeInTheDocument();
  });

  it("the owner's menu has Export…, which opens the export dialog of that space", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    vi.stubGlobal("fetch", fetchMock);

    try {
      renderNav();
      await choose("More options for Plans", "Export…");

      const dialog = await screen.findByRole("dialog", {
        name: "Export documents",
      });

      expect(dialog).toHaveTextContent("Plans");
      fireEvent.click(within(dialog).getByRole("button", { name: "Download" }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        `/api/documents/export?scope=space&format=markdown&space=${PLANS.id}&preflight=1`,
      );
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
