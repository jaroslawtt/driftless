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
import { DocumentSaveProvider } from "../document-save-provider/document-save-provider";
import { ShareDialog } from "./share-dialog";
import {
  documentMemberDeleteAction,
  documentMemberUpdateAction,
  documentSharingGetAction,
  type DocumentSharing,
  shareLinkDeleteAction,
  shareLinkRegenerateAction,
  shareLinkUpdateAction,
} from "~/packages/documents/documents";

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(),
  documentUpdateAction: vi.fn(),
  documentSharingGetAction: vi.fn(),
  shareLinkUpdateAction: vi.fn(),
  shareLinkDeleteAction: vi.fn(),
  shareLinkRegenerateAction: vi.fn(),
  documentMemberUpdateAction: vi.fn(),
  documentMemberDeleteAction: vi.fn(),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const TOKEN = "share-link-token-".padEnd(43, "a");
const NEW_TOKEN = "share-link-token-".padEnd(43, "b");
const ADA = {
  userId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "ada@example.com",
  role: "viewer",
} as const;
const ALAN = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "alan@example.com",
  role: "editor",
} as const;

const SHARED: DocumentSharing = {
  link: { token: TOKEN, role: "viewer" },
  members: [ADA, ALAN],
};

const FORBIDDEN = "You do not have permission to do this with the document";

// jsdom не знает pointer capture и прокрутки, которые зовёт Radix Select.
beforeAll(() => {
  Element.prototype.hasPointerCapture = (): boolean => false;
  Element.prototype.releasePointerCapture = (): void => undefined;
  Element.prototype.scrollIntoView = (): void => undefined;
});

const writeText = vi.fn((_text: string) => Promise.resolve());

beforeEach(() => {
  vi.mocked(documentSharingGetAction).mockResolvedValue({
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

const renderDialog = (
  access: "editor" | "owner" | "viewer" = "owner",
  document: null | { id: string; version: number } = {
    id: DOCUMENT_ID,
    version: 3,
  },
): void => {
  render(
    <DocumentSaveProvider document={document} access={access}>
      <ShareDialog />
    </DocumentSaveProvider>,
  );
};

const openDialog = async (): Promise<HTMLElement> => {
  renderDialog();
  fireEvent.click(screen.getByRole("button", { name: "Share" }));

  const dialog = await screen.findByRole("dialog", { name: "Share document" });

  await within(dialog).findByRole("heading", { name: "People with access" });

  return dialog;
};

// Radix Select с клавиатуры: Enter открывает список, Enter на пункте выбирает.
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
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("ShareDialog", () => {
  it.each([
    ["editor", { id: DOCUMENT_ID, version: 3 }],
    ["viewer", { id: DOCUMENT_ID, version: 3 }],
    ["owner до создания документа", null],
  ] as const)("%s — кнопки Share нет", (_case, document) => {
    renderDialog(
      _case === "owner до создания документа" ? "owner" : _case,
      document,
    );

    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });

  it("открывается по Share: ссылка, её роль, участники; Escape возвращает фокус на Share", async () => {
    const dialog = await openDialog();

    expect(documentSharingGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(
      within(dialog).getByRole("switch", { name: "Anyone with the link" }),
    ).toBeChecked();
    expect(
      within(dialog).getByRole("combobox", { name: "People with the link" }),
    ).toHaveTextContent("Can view");
    // Ссылка абсолютная: origin страницы и /share/<token>.
    expect(
      within(dialog).getByRole("textbox", { name: "Share link" }),
    ).toHaveValue(`${window.location.origin}/share/${TOKEN}`);

    const list = within(dialog).getByRole("list");

    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining("ada@example.com"),
      expect.stringContaining("alan@example.com"),
    ]);
    expect(
      within(dialog).getByRole("combobox", { name: "Role of ada@example.com" }),
    ).toHaveTextContent("Can view");
    expect(
      within(dialog).getByRole("combobox", {
        name: "Role of alan@example.com",
      }),
    ).toHaveTextContent("Can edit");
    expect(
      within(dialog).getByRole("button", { name: "Remove ada@example.com" }),
    ).toBeVisible();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getByRole("button", { name: "Share" })).toHaveFocus();
  });

  it("без ссылки и участников: выключатель выключен, «Only you have access»", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });

    const dialog = await openDialog();

    expect(
      within(dialog).getByRole("switch", { name: "Anyone with the link" }),
    ).not.toBeChecked();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).getByText("Only you have access")).toBeVisible();
  });

  it("ошибка загрузки — текстом в диалоге, Try again грузит снова", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValueOnce({
      status: "error",
      message: FORBIDDEN,
    });
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      `Couldn't load sharing settings. ${FORBIDDEN}`,
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));

    expect(
      await within(dialog).findByRole("switch", {
        name: "Anyone with the link",
      }),
    ).toBeChecked();
    expect(documentSharingGetAction).toHaveBeenCalledTimes(2);
  });

  it("включение ссылки: PUT с ролью Can view, появляется ссылка", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });
    vi.mocked(shareLinkUpdateAction).mockResolvedValue({
      status: "success",
      data: { token: TOKEN, role: "viewer" },
    });

    const dialog = await openDialog();

    fireEvent.click(
      within(dialog).getByRole("switch", { name: "Anyone with the link" }),
    );

    expect(
      await within(dialog).findByRole("textbox", { name: "Share link" }),
    ).toHaveValue(`${window.location.origin}/share/${TOKEN}`);
    expect(shareLinkUpdateAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID, {
      role: "viewer",
    });
  });

  it("выключение ссылки: DELETE, ссылки больше нет", async () => {
    vi.mocked(shareLinkDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await openDialog();

    fireEvent.click(
      within(dialog).getByRole("switch", { name: "Anyone with the link" }),
    );

    await waitFor(() => {
      expect(within(dialog).queryByRole("textbox")).toBeNull();
    });
    expect(shareLinkDeleteAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID);
    expect(
      within(dialog).getByRole("switch", { name: "Anyone with the link" }),
    ).not.toBeChecked();
  });

  it("роль ссылки: PUT с новой ролью", async () => {
    vi.mocked(shareLinkUpdateAction).mockResolvedValue({
      status: "success",
      data: { token: TOKEN, role: "editor" },
    });

    const dialog = await openDialog();
    const trigger = within(dialog).getByRole("combobox", {
      name: "People with the link",
    });

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(shareLinkUpdateAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID, {
      role: "editor",
    });
    expect(trigger).toHaveTextContent("Can edit");
  });

  it("отказ backend: роль возвращается, ошибка текстом в диалоге", async () => {
    vi.mocked(shareLinkUpdateAction).mockResolvedValue({
      status: "error",
      message: FORBIDDEN,
    });

    const dialog = await openDialog();
    const trigger = within(dialog).getByRole("combobox", {
      name: "People with the link",
    });

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(trigger).toHaveTextContent("Can view");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(FORBIDDEN);
  });

  it("Copy link: ссылка в буфере, «Copied» в aria-live", async () => {
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "Copy link" }));
    await flush();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/share/${TOKEN}`,
    );

    const notice = within(dialog).getByText("Copied");

    expect(notice).toHaveAttribute("aria-live", "polite");
  });

  it("Reset link: только после подтверждения; Cancel ничего не шлёт", async () => {
    vi.mocked(shareLinkRegenerateAction).mockResolvedValue({
      status: "success",
      data: { token: NEW_TOKEN, role: "viewer" },
    });

    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));

    let confirm = await screen.findByRole("alertdialog", {
      name: "Reset the share link?",
    });

    expect(confirm).toHaveAccessibleDescription(
      "Anyone with the old link won’t be able to join. People who already joined keep access.",
    );

    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(shareLinkRegenerateAction).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));
    confirm = await screen.findByRole("alertdialog");
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Reset link" }),
    );
    await flush();

    expect(shareLinkRegenerateAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(
      within(dialog).getByRole("textbox", { name: "Share link" }),
    ).toHaveValue(`${window.location.origin}/share/${NEW_TOKEN}`);
    expect(
      within(dialog).getByText("Link reset. The old link no longer works."),
    ).toHaveAttribute("aria-live", "polite");
  });

  it("роль участника: PATCH участника с новой ролью", async () => {
    vi.mocked(documentMemberUpdateAction).mockResolvedValue({
      status: "success",
      data: { ...ADA, role: "editor" },
    });

    const dialog = await openDialog();
    const trigger = within(dialog).getByRole("combobox", {
      name: "Role of ada@example.com",
    });

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(documentMemberUpdateAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
      ADA.userId,
      { role: "editor" },
    );
    expect(trigger).toHaveTextContent("Can edit");
  });

  it("Remove: DELETE участника, он пропадает, фокус на заголовке списка", async () => {
    vi.mocked(documentMemberDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await openDialog();
    const remove = within(dialog).getByRole("button", {
      name: "Remove ada@example.com",
    });

    remove.focus();
    fireEvent.click(remove);
    await flush();

    expect(documentMemberDeleteAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
      ADA.userId,
    );
    expect(within(dialog).queryByText("ada@example.com")).toBeNull();
    expect(within(dialog).getByText("alan@example.com")).toBeVisible();
    expect(
      within(dialog).getByRole("heading", { name: "People with access" }),
    ).toHaveFocus();
  });

  it("изменения уходят по очереди, в порядке, в котором сделаны", async () => {
    let finishFirst: () => void = () => undefined;

    vi.mocked(documentMemberUpdateAction)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = (): void => {
              resolve({ status: "success", data: { ...ADA, role: "editor" } });
            };
          }),
      )
      .mockResolvedValueOnce({ status: "success", data: ADA });

    const dialog = await openDialog();
    const trigger = within(dialog).getByRole("combobox", {
      name: "Role of ada@example.com",
    });

    await chooseRole(trigger, "Can edit");
    await chooseRole(trigger, "Can view");
    await flush();

    // Второе изменение ждёт ответа на первое.
    expect(documentMemberUpdateAction).toHaveBeenCalledOnce();

    finishFirst();
    await flush();

    expect(vi.mocked(documentMemberUpdateAction).mock.calls).toEqual([
      [DOCUMENT_ID, ADA.userId, { role: "editor" }],
      [DOCUMENT_ID, ADA.userId, { role: "viewer" }],
    ]);
    expect(trigger).toHaveTextContent("Can view");
  });
});
