import { type SpaceSharingResponseDto } from "@shared/index";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SpaceShareDialog } from "./space-share-dialog";
import {
  spaceMemberDeleteAction,
  spaceMemberUpdateAction,
  spaceShareLinkDeleteAction,
  spaceShareLinkRegenerateAction,
  spaceShareLinkUpdateAction,
  spaceSharingGetAction,
} from "~/packages/spaces/spaces";

vi.mock("~/packages/spaces/spaces", () => ({
  spaceSharingGetAction: vi.fn(),
  spaceShareLinkUpdateAction: vi.fn(),
  spaceShareLinkDeleteAction: vi.fn(),
  spaceShareLinkRegenerateAction: vi.fn(),
  spaceMemberUpdateAction: vi.fn(),
  spaceMemberDeleteAction: vi.fn(),
}));

const SPACE = { id: "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d", name: "Plans" };
const TOKEN = "space-link-token-".padEnd(43, "a");
const NEW_TOKEN = "space-link-token-".padEnd(43, "b");
const JOINED = "2026-11-15T10:00:00.000Z";
const ADA = {
  userId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "ada@example.com",
  role: "viewer",
  joinedAt: JOINED,
} as const;
const ALAN = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "alan@example.com",
  role: "editor",
  joinedAt: JOINED,
} as const;
const SHARED: SpaceSharingResponseDto = {
  link: { token: TOKEN, role: "viewer" },
  members: [ADA, ALAN],
};

const onClose = vi.fn();

// jsdom has no pointer capture or scrolling, which Radix Select calls.
beforeAll(() => {
  Element.prototype.hasPointerCapture = (): boolean => false;
  Element.prototype.releasePointerCapture = (): void => undefined;
  Element.prototype.scrollIntoView = (): void => undefined;
});

const writeText = vi.fn((_text: string) => Promise.resolve());

beforeEach(() => {
  vi.mocked(spaceSharingGetAction).mockResolvedValue({
    status: "success",
    data: SHARED,
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

const renderOpen = async (): Promise<HTMLElement> => {
  render(<SpaceShareDialog space={SPACE} onClose={onClose} />);

  const dialog = await screen.findByRole("dialog", { name: "Share “Plans”" });

  await within(dialog).findByRole("heading", { name: "People in this space" });

  return dialog;
};

const getSwitch = (dialog: HTMLElement): HTMLElement =>
  within(dialog).getByRole("switch", { name: "Anyone with the link" });
const getLinkRole = (dialog: HTMLElement): HTMLElement =>
  within(dialog).getByRole("combobox", { name: "People with the link" });
const getNotice = (dialog: HTMLElement): HTMLElement => {
  const notice = dialog.querySelector("[aria-live='polite']");

  if (!(notice instanceof HTMLElement)) {
    throw new Error("no notice line");
  }

  return notice;
};
const getAlert = (dialog: HTMLElement): HTMLElement =>
  within(dialog).getByRole("alert");

const chooseRole = async (
  trigger: HTMLElement,
  label: string,
): Promise<void> => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("option", { name: label }), {
    key: "Enter",
  });
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

describe("SpaceShareDialog", () => {
  it("loads the sharing on every opening and shows the link and the members", async () => {
    const dialog = await renderOpen();

    expect(spaceSharingGetAction).toHaveBeenCalledWith(SPACE.id);
    expect(getSwitch(dialog)).toBeChecked();
    expect(getLinkRole(dialog)).toHaveTextContent("Can view");
    expect(
      within(dialog).getByRole("textbox", { name: "Space link" }),
    ).toHaveValue(`${window.location.origin}/space-invite/${TOKEN}`);
    expect(
      within(within(dialog).getByRole("list")).getAllByRole("listitem"),
    ).toHaveLength(2);

    cleanup();
    await renderOpen();

    expect(spaceSharingGetAction).toHaveBeenCalledTimes(2);
  });

  it("a load that fails shows the reason and Try again reads it again", async () => {
    vi.mocked(spaceSharingGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "forbidden",
      message: "You do not have permission",
    });
    render(<SpaceShareDialog space={SPACE} onClose={onClose} />);

    const dialog = await screen.findByRole("dialog");

    expect(
      await within(dialog).findByText(
        "Couldn't load sharing settings. You do not have permission",
      ),
    ).toHaveAttribute("role", "alert");

    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));

    expect(
      await within(dialog).findByRole("switch", {
        name: "Anyone with the link",
      }),
    ).toBeInTheDocument();
  });

  it("turning the link on creates it as Can view, only from the answer", async () => {
    vi.mocked(spaceSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });
    const put =
      createDeferred<Awaited<ReturnType<typeof spaceShareLinkUpdateAction>>>();

    vi.mocked(spaceShareLinkUpdateAction).mockReturnValue(put.promise);

    const dialog = await renderOpen();

    expect(getSwitch(dialog)).not.toBeChecked();
    expect(
      within(dialog).getByText("Only you have access"),
    ).toBeInTheDocument();

    fireEvent.click(getSwitch(dialog));
    await flush();

    expect(spaceShareLinkUpdateAction).toHaveBeenCalledWith(SPACE.id, {
      role: "viewer",
    });
    expect(getNotice(dialog)).toHaveTextContent("Saving…");
    expect(getSwitch(dialog)).toHaveAttribute("aria-disabled", "true");
    expect(getSwitch(dialog)).not.toBeChecked();

    await act(async () => {
      put.resolve({
        status: "success",
        data: { token: TOKEN, role: "viewer" },
      });
      await put.promise;
    });

    expect(getSwitch(dialog)).toBeChecked();
    expect(getNotice(dialog)).not.toHaveTextContent("Saving…");
  });

  it("turning the link off asks first, then deletes it", async () => {
    vi.mocked(spaceShareLinkDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await renderOpen();

    fireEvent.click(getSwitch(dialog));

    const confirm = await screen.findByRole("alertdialog", {
      name: "Turn off the link?",
    });

    expect(spaceShareLinkDeleteAction).not.toHaveBeenCalled();

    fireEvent.click(within(confirm).getByRole("button", { name: "Turn off" }));
    await flush();
    await waitFor(() => {
      expect(getSwitch(dialog)).not.toBeChecked();
    });

    expect(spaceShareLinkDeleteAction).toHaveBeenCalledWith(SPACE.id);
    expect(getNotice(dialog)).toHaveTextContent("Link turned off");
  });

  it("changes the link's role", async () => {
    vi.mocked(spaceShareLinkUpdateAction).mockResolvedValue({
      status: "success",
      data: { token: TOKEN, role: "editor" },
    });

    const dialog = await renderOpen();

    await chooseRole(getLinkRole(dialog), "Can edit");
    await flush();

    expect(spaceShareLinkUpdateAction).toHaveBeenCalledWith(SPACE.id, {
      role: "editor",
    });
    await waitFor(() => {
      expect(getLinkRole(dialog)).toHaveTextContent("Can edit");
    });
  });

  it("Reset link asks, then shows the new link", async () => {
    vi.mocked(spaceShareLinkRegenerateAction).mockResolvedValue({
      status: "success",
      data: { token: NEW_TOKEN, role: "viewer" },
    });

    const dialog = await renderOpen();

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));

    const confirm = await screen.findByRole("alertdialog", {
      name: "Reset the space link?",
    });

    fireEvent.click(
      within(confirm).getByRole("button", { name: "Reset link" }),
    );
    await flush();

    await waitFor(() => {
      expect(
        within(dialog).getByRole("textbox", { name: "Space link" }),
      ).toHaveValue(`${window.location.origin}/space-invite/${NEW_TOKEN}`);
    });
    expect(getNotice(dialog)).toHaveTextContent(
      "Link reset. The old link no longer works.",
    );
  });

  it("Copy link writes the absolute URL to the clipboard", async () => {
    const dialog = await renderOpen();

    fireEvent.click(within(dialog).getByRole("button", { name: "Copy link" }));
    await flush();

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/space-invite/${TOKEN}`,
    );
    expect(getNotice(dialog)).toHaveTextContent("Copied");
  });

  it("changes a member's role from the answer", async () => {
    vi.mocked(spaceMemberUpdateAction).mockResolvedValue({
      status: "success",
      data: { ...ADA, role: "editor" },
    });

    const dialog = await renderOpen();
    const trigger = within(dialog).getByRole("combobox", {
      name: "Role of ada@example.com",
    });

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(spaceMemberUpdateAction).toHaveBeenCalledWith(SPACE.id, ADA.userId, {
      role: "editor",
    });
    await waitFor(() => {
      expect(trigger).toHaveTextContent("Can edit");
    });
  });

  it("Remove explains the loss of access, deletes only after confirming, and moves focus to the list's heading", async () => {
    vi.mocked(spaceMemberDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await renderOpen();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove ada@example.com" }),
    );

    const confirm = await screen.findByRole("alertdialog", {
      name: "Remove ada@example.com?",
    });

    expect(confirm).toHaveTextContent(
      "They lose access to every document in “Plans”, except those shared with them separately.",
    );
    expect(spaceMemberDeleteAction).not.toHaveBeenCalled();

    fireEvent.click(within(confirm).getByRole("button", { name: "Remove" }));
    await flush();

    await waitFor(() => {
      expect(
        within(dialog).queryByRole("button", {
          name: "Remove ada@example.com",
        }),
      ).toBeNull();
    });
    expect(spaceMemberDeleteAction).toHaveBeenCalledWith(SPACE.id, ADA.userId);
    expect(getNotice(dialog)).toHaveTextContent("Removed ada@example.com");
    expect(
      within(dialog).getByRole("heading", { name: "People in this space" }),
    ).toHaveFocus();
  });

  it("one change at a time: a second control does nothing while one is out", async () => {
    const put =
      createDeferred<Awaited<ReturnType<typeof spaceShareLinkUpdateAction>>>();

    vi.mocked(spaceShareLinkUpdateAction).mockReturnValue(put.promise);

    const dialog = await renderOpen();

    await chooseRole(getLinkRole(dialog), "Can edit");
    await flush();

    expect(getLinkRole(dialog)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("button", { name: "Copy link" }),
    ).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remove ada@example.com" }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(spaceShareLinkUpdateAction).toHaveBeenCalledTimes(1);

    // Escape does not close the dialog while the change is out.
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      put.resolve({
        status: "success",
        data: { token: TOKEN, role: "editor" },
      });
      await put.promise;
    });
  });

  it("a refusal is shown in an alert and changes nothing; a throw frees the dialog", async () => {
    vi.mocked(spaceShareLinkUpdateAction)
      .mockResolvedValueOnce({
        status: "error",
        reason: "member-limit",
        message: "This space has the most members it can have.",
      })
      .mockImplementationOnce(() => {
        throw new Error("boom");
      });

    const dialog = await renderOpen();
    const trigger = getLinkRole(dialog);

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(getAlert(dialog)).toHaveTextContent(
      "This space has the most members it can have.",
    );
    expect(trigger).toHaveTextContent("Can view");
    expect(trigger).toHaveAttribute("aria-disabled", "false");

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(getAlert(dialog)).toHaveTextContent(
      "Something went wrong. Please try again.",
    );
    expect(trigger).toHaveAttribute("aria-disabled", "false");
  });

  it("after loading, focus goes to the link switch", async () => {
    const dialog = await renderOpen();

    await waitFor(() => {
      expect(getSwitch(dialog)).toHaveFocus();
    });
  });
});
