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
  documentPublicationGetAction,
  documentPublicationPublishAction,
  documentPublicationUnpublishAction,
} from "~/packages/document-publications/document-publications";
import {
  documentMemberDeleteAction,
  documentMemberUpdateAction,
  documentSharingGetAction,
  type DocumentSharing,
  type DocumentSharingActionResult,
  shareLinkDeleteAction,
  shareLinkRegenerateAction,
  shareLinkUpdateAction,
} from "~/packages/documents/documents";

// DocumentSaveProvider берёт роутер (router.refresh при смене роли) и
// открывает соединение с комнатой документа; диалогу ни то ни другое не
// нужно.
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));
vi.mock("../../helpers/create-collaboration-connection.helper", async () => {
  const { Awareness } = await import("y-protocols/awareness");
  const { Doc } = await import("yjs");

  return {
    createPendingChanges: () => ({ made: 0, confirmed: 0 }),
    createCollaborationConnection: vi.fn(() => ({
      awareness: new Awareness(new Doc()),
      connect: vi.fn(),
      fail: vi.fn(),
      destroy: vi.fn(),
    })),
  };
});

vi.mock("~/packages/document-publications/document-publications", () => ({
  documentPublicationGetAction: vi.fn(),
  documentPublicationPublishAction: vi.fn(),
  documentPublicationUnpublishAction: vi.fn(),
}));

vi.mock("~/packages/documents/documents", () => ({
  collaborationTicketAction: vi.fn(),
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
  documentSharingGetAction: vi.fn(),
  shareLinkUpdateAction: vi.fn(),
  shareLinkDeleteAction: vi.fn(),
  shareLinkRegenerateAction: vi.fn(),
  documentMemberUpdateAction: vi.fn(),
  documentMemberDeleteAction: vi.fn(),
}));

const USER = { id: "user-id", name: "Ada Lovelace" };
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const TOKEN = "share-link-token-".padEnd(43, "a");
const NEW_TOKEN = "share-link-token-".padEnd(43, "b");
const ADA = {
  userId: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "ada@example.com",
  role: "viewer",
  directRole: "viewer",
  space: null,
} as const;
const ALAN = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "alan@example.com",
  role: "editor",
  directRole: "editor",
  space: null,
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
  // Web publishing is off unless a test turns it on (the backend's 404).
  vi.mocked(documentPublicationGetAction).mockResolvedValue({
    status: "error",
    reason: "not-found",
    message: "Not found",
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

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

const renderDialog = (
  access: "editor" | "owner" | "viewer" = "owner",
  document: null | { id: string; version: number } = {
    id: DOCUMENT_ID,
    version: 3,
  },
): void => {
  render(
    <DocumentSaveProvider document={document} access={access} user={USER}>
      <ShareDialog />
    </DocumentSaveProvider>,
  );
};

const getShareButton = (): HTMLElement => {
  return screen.getByRole("button", { name: "Share" });
};

// Открывает диалог и ждёт, пока загрузится состояние доступа.
const openDialog = async (): Promise<HTMLElement> => {
  fireEvent.click(getShareButton());

  const dialog = await screen.findByRole("dialog", { name: "Share document" });

  await within(dialog).findByRole("heading", { name: "People with access" });

  return dialog;
};

const renderOpen = async (): Promise<HTMLElement> => {
  renderDialog();

  return openDialog();
};

const getSwitch = (dialog: HTMLElement): HTMLElement => {
  return within(dialog).getByRole("switch", { name: "Anyone with the link" });
};

const getLinkRole = (dialog: HTMLElement): HTMLElement => {
  return within(dialog).getByRole("combobox", { name: "People with the link" });
};

// Строка уведомлений (aria-live) и область ошибок (alert) диалога.
const getNotice = (dialog: HTMLElement): HTMLElement => {
  const notice = dialog.querySelector("[aria-live='polite']");

  if (!(notice instanceof HTMLElement)) {
    throw new Error("нет строки уведомлений");
  }

  return notice;
};

const getAlert = (dialog: HTMLElement): HTMLElement => {
  return within(dialog).getByRole("alert");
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
    ["editor", "editor", { id: DOCUMENT_ID, version: 3 }],
    ["viewer", "viewer", { id: DOCUMENT_ID, version: 3 }],
    ["owner до создания документа", "owner", null],
  ] as const)("%s — кнопки Share нет", (_case, access, document) => {
    renderDialog(access, document);

    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });

  it("открывается: ссылка, роль, участники, фокус на выключателе; Escape возвращает фокус на Share", async () => {
    const dialog = await renderOpen();

    expect(documentSharingGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(getSwitch(dialog)).toBeChecked();
    expect(getSwitch(dialog)).toHaveFocus();
    expect(getLinkRole(dialog)).toHaveTextContent("Can view");
    // Ссылка абсолютная: origin страницы и /share/<token>.
    expect(
      within(dialog).getByRole("textbox", { name: "Share link" }),
    ).toHaveValue(`${window.location.origin}/share/${TOKEN}`);
    expect(
      within(within(dialog).getByRole("list"))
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
    // Много участников: содержимое прокручивается, заголовок достижим.
    expect(dialog).toHaveClass("overflow-y-auto");

    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(getShareButton()).toHaveFocus();
  });

  // Раскладку jsdom не считает: проверяются классы, которые её задают.
  // DialogContent из shadcn — grid, а у элемента grid min-width: auto, и
  // длинный email растягивал колонку шире диалога: переключатель, роли,
  // Copy link и Remove уходили за правый край, а открытый Select прокручивал
  // диалог вбок.
  it("длинный email не расширяет диалог: колонка по ширине диалога, email обрезан, полный — в title", async () => {
    const email = "e2e-member-1790675999-with-a-very-long-name@example.test";

    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { ...SHARED, members: [{ ...ADA, email }] },
    });

    const dialog = await renderOpen();

    expect(dialog).toHaveClass(
      "grid-cols-[minmax(0,1fr)]",
      "overflow-x-hidden",
      "overflow-y-auto",
    );

    const row = within(dialog).getByRole("listitem");
    const name = within(row).getByText(email);

    expect(name).toHaveAttribute("title", email);
    expect(name).toHaveClass("min-w-0", "truncate");
    expect(row).toHaveClass("min-w-0");
    expect(
      within(dialog)
        .getByRole("textbox", { name: "Share link" })
        .closest("div.flex"),
    ).toHaveClass("min-w-0");
    // «Removed <email>» и ошибки переносятся, а не уходят за край.
    expect(getNotice(dialog)).toHaveClass("wrap-break-word");
    expect(getAlert(dialog)).toHaveClass("wrap-break-word");
  });

  // Select, вложенный AlertDialog и сам Dialog — все z-50 в своих порталах,
  // и при равном z-index выше тот, что позже в body. Список ролей и диалог
  // подтверждения открываются после Share и должны лежать в DOM после него.
  it("список ролей и подтверждение лежат в body после диалога — поверх него", async () => {
    const dialog = await renderOpen();

    fireEvent.keyDown(getLinkRole(dialog), { key: "Enter" });

    const listbox = await screen.findByRole("listbox");

    expect(
      dialog.compareDocumentPosition(listbox) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(dialog.contains(listbox)).toBe(false);

    fireEvent.keyDown(listbox, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));

    const confirm = await screen.findByRole("alertdialog", {
      name: "Reset the share link?",
    });

    expect(
      dialog.compareDocumentPosition(confirm) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(dialog.contains(confirm)).toBe(false);
  });

  it("без ссылки и участников: выключатель выключен, «Only you have access»", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });

    const dialog = await renderOpen();

    expect(getSwitch(dialog)).not.toBeChecked();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).getByText("Only you have access")).toBeVisible();
  });

  it("ошибка загрузки — текстом в диалоге; Try again грузит снова и ставит фокус на выключатель", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValueOnce({
      status: "error",
      message: FORBIDDEN,
    });
    renderDialog();
    fireEvent.click(getShareButton());

    const dialog = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(
      await within(dialog).findByText(
        `Couldn't load sharing settings. ${FORBIDDEN}`,
      ),
    ).toHaveAttribute("role", "alert");

    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(getSwitch(dialog)).toHaveFocus();
    });
    expect(documentSharingGetAction).toHaveBeenCalledTimes(2);
  });

  it("включение ссылки: пока запрос в пути — «Saving…» и всё неактивно; потом ссылка", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [ADA] },
    });

    const put =
      createDeferred<Awaited<ReturnType<typeof shareLinkUpdateAction>>>();

    vi.mocked(shareLinkUpdateAction).mockReturnValueOnce(put.promise);

    const dialog = await renderOpen();

    fireEvent.click(getSwitch(dialog));

    expect(getNotice(dialog)).toHaveTextContent("Saving…");
    // Состояние — только из ответа: выключатель ещё выключен.
    expect(getSwitch(dialog)).not.toBeChecked();
    expect(getSwitch(dialog)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("combobox", { name: "Role of ada@example.com" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("button", { name: "Remove ada@example.com" }),
    ).toHaveAttribute("aria-disabled", "true");

    // Повторное нажатие ничего не шлёт (запрос уходит микрозадачей позже).
    fireEvent.click(getSwitch(dialog));
    await flush();
    expect(shareLinkUpdateAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID, {
      role: "viewer",
    });

    put.resolve({ status: "success", data: { token: TOKEN, role: "viewer" } });
    await flush();

    expect(
      within(dialog).getByRole("textbox", { name: "Share link" }),
    ).toHaveValue(`${window.location.origin}/share/${TOKEN}`);
    expect(getSwitch(dialog)).toBeChecked();
    expect(getSwitch(dialog)).toHaveAttribute("aria-disabled", "false");
    expect(getNotice(dialog)).not.toHaveTextContent("Saving…");
  });

  it("выключение ссылки спрашивает; Cancel ничего не шлёт и возвращает фокус на выключатель", async () => {
    vi.mocked(shareLinkDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await renderOpen();

    fireEvent.click(getSwitch(dialog));

    let confirm = await screen.findByRole("alertdialog", {
      name: "Turn off the link?",
    });

    expect(confirm).toHaveAccessibleDescription(
      "People who haven’t opened it yet won’t be able to join. Turning it on again creates a new link. People who already joined keep access.",
    );

    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(shareLinkDeleteAction).not.toHaveBeenCalled();
    expect(getSwitch(dialog)).toBeChecked();
    expect(getSwitch(dialog)).toHaveFocus();

    fireEvent.click(getSwitch(dialog));
    confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Turn off" }));
    await flush();

    expect(shareLinkDeleteAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID);
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(getSwitch(dialog)).not.toBeChecked();
    expect(getSwitch(dialog)).toHaveFocus();
    expect(getNotice(dialog)).toHaveTextContent("Link turned off");
  });

  it("роль ссылки: меняется только ответом backend", async () => {
    const put =
      createDeferred<Awaited<ReturnType<typeof shareLinkUpdateAction>>>();

    vi.mocked(shareLinkUpdateAction).mockReturnValueOnce(put.promise);

    const dialog = await renderOpen();
    const trigger = getLinkRole(dialog);

    await chooseRole(trigger, "Can edit");

    expect(shareLinkUpdateAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID, {
      role: "editor",
    });
    expect(trigger).toHaveTextContent("Can view");

    put.resolve({ status: "success", data: { token: TOKEN, role: "editor" } });
    await flush();

    expect(trigger).toHaveTextContent("Can edit");
  });

  it("отказ в роли участника: ошибка в диалоге, роль — как на сервере", async () => {
    vi.mocked(documentMemberUpdateAction).mockResolvedValue({
      status: "error",
      message: FORBIDDEN,
    });

    const dialog = await renderOpen();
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
    expect(trigger).toHaveTextContent("Can view");
    expect(getAlert(dialog)).toHaveTextContent(FORBIDDEN);
    expect(trigger).toHaveAttribute("aria-disabled", "false");
  });

  it("первый запрос не прошёл — диалог работает дальше, удачный запрос убирает ошибку", async () => {
    vi.mocked(shareLinkUpdateAction)
      .mockResolvedValueOnce({ status: "error", message: FORBIDDEN })
      .mockResolvedValueOnce({
        status: "success",
        data: { token: TOKEN, role: "editor" },
      });

    const dialog = await renderOpen();
    const trigger = getLinkRole(dialog);

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(getAlert(dialog)).toHaveTextContent(FORBIDDEN);
    expect(trigger).toHaveTextContent("Can view");

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(shareLinkUpdateAction).toHaveBeenCalledTimes(2);
    expect(trigger).toHaveTextContent("Can edit");
    expect(getAlert(dialog)).toBeEmptyDOMElement();
  });

  it("тот же отказ дважды — новый узел в alert, объявляется снова", async () => {
    vi.mocked(shareLinkUpdateAction).mockResolvedValue({
      status: "error",
      message: FORBIDDEN,
    });

    const dialog = await renderOpen();

    await chooseRole(getLinkRole(dialog), "Can edit");
    await flush();

    const first = getAlert(dialog).firstElementChild;

    await chooseRole(getLinkRole(dialog), "Can edit");
    await flush();

    const second = getAlert(dialog).firstElementChild;

    expect(second).toHaveTextContent(FORBIDDEN);
    expect(second).not.toBe(first);
  });

  it("Copy link: ссылка в буфере, «Copied» в aria-live; второе копирование объявляется снова", async () => {
    const dialog = await renderOpen();
    const copy = within(dialog).getByRole("button", { name: "Copy link" });

    fireEvent.click(copy);
    await flush();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/share/${TOKEN}`,
    );
    expect(getNotice(dialog)).toHaveTextContent("Copied");

    const first = getNotice(dialog).firstElementChild;

    fireEvent.click(copy);
    await flush();

    expect(getNotice(dialog).firstElementChild).toHaveTextContent("Copied");
    expect(getNotice(dialog).firstElementChild).not.toBe(first);
  });

  it("Reset link: Cancel ничего не шлёт; подтверждение — новая ссылка; фокус оба раза на Reset link", async () => {
    vi.mocked(shareLinkRegenerateAction).mockResolvedValue({
      status: "success",
      data: { token: NEW_TOKEN, role: "viewer" },
    });

    const dialog = await renderOpen();
    const reset = within(dialog).getByRole("button", { name: "Reset link" });

    fireEvent.click(reset);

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
    expect(reset).toHaveFocus();

    fireEvent.click(reset);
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
    expect(getNotice(dialog)).toHaveTextContent(
      "Link reset. The old link no longer works.",
    );
    expect(reset).toHaveFocus();
  });

  it("Reset и смена роли не перемежаются: пока reset в пути, роль не выбрать и Reset не открыть", async () => {
    const regenerate =
      createDeferred<Awaited<ReturnType<typeof shareLinkRegenerateAction>>>();

    vi.mocked(shareLinkRegenerateAction).mockReturnValueOnce(
      regenerate.promise,
    );

    const dialog = await renderOpen();
    const reset = within(dialog).getByRole("button", { name: "Reset link" });

    fireEvent.click(reset);
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Reset link",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    const trigger = getLinkRole(dialog);

    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(reset).toHaveAttribute("aria-disabled", "true");

    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.queryByRole("option")).toBeNull();
    fireEvent.click(reset);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(shareLinkUpdateAction).not.toHaveBeenCalled();

    regenerate.resolve({
      status: "success",
      data: { token: NEW_TOKEN, role: "viewer" },
    });
    await flush();

    expect(trigger).toHaveAttribute("aria-disabled", "false");
    expect(shareLinkRegenerateAction).toHaveBeenCalledOnce();
  });

  it("Remove без подтверждения: DELETE, «Removed …» объявлено, фокус на заголовке списка", async () => {
    vi.mocked(documentMemberDeleteAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await renderOpen();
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
    expect(getNotice(dialog)).toHaveTextContent("Removed ada@example.com");
  });

  it("Remove: фокус, который пользователь увёл, остаётся на месте", async () => {
    const deletion =
      createDeferred<Awaited<ReturnType<typeof documentMemberDeleteAction>>>();

    vi.mocked(documentMemberDeleteAction).mockReturnValueOnce(deletion.promise);

    const dialog = await renderOpen();
    const remove = within(dialog).getByRole("button", {
      name: "Remove ada@example.com",
    });
    const copy = within(dialog).getByRole("button", { name: "Copy link" });

    remove.focus();
    fireEvent.click(remove);
    copy.focus();
    deletion.resolve({ status: "success", data: null });
    await flush();

    expect(within(dialog).queryByText("ada@example.com")).toBeNull();
    expect(copy).toHaveFocus();
  });

  it("закрыт с запросом в пути: при открытии «Saving…», загрузка после ответа, отказ показан", async () => {
    const put =
      createDeferred<Awaited<ReturnType<typeof shareLinkUpdateAction>>>();

    vi.mocked(shareLinkUpdateAction).mockReturnValueOnce(put.promise);

    let dialog = await renderOpen();

    await chooseRole(getLinkRole(dialog), "Can edit");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    fireEvent.click(getShareButton());
    dialog = await screen.findByRole("dialog", { name: "Share document" });

    expect(getNotice(dialog)).toHaveTextContent("Saving…");
    expect(getLinkRole(dialog)).toHaveAttribute("aria-disabled", "true");
    // Загрузка ждёт ответа на изменение.
    expect(documentSharingGetAction).toHaveBeenCalledOnce();

    put.resolve({ status: "error", message: FORBIDDEN });
    await flush();

    expect(documentSharingGetAction).toHaveBeenCalledTimes(2);
    expect(getAlert(dialog)).toHaveTextContent(FORBIDDEN);
    expect(getLinkRole(dialog)).toHaveTextContent("Can view");
    expect(getLinkRole(dialog)).toHaveAttribute("aria-disabled", "false");
  });

  it("отказ, пришедший при закрытом диалоге, показан при следующем открытии", async () => {
    const put =
      createDeferred<Awaited<ReturnType<typeof shareLinkUpdateAction>>>();

    vi.mocked(shareLinkUpdateAction).mockReturnValueOnce(put.promise);

    let dialog = await renderOpen();

    await chooseRole(getLinkRole(dialog), "Can edit");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    put.resolve({ status: "error", message: FORBIDDEN });
    await flush();

    dialog = await openDialog();

    expect(getAlert(dialog)).toHaveTextContent(FORBIDDEN);
  });

  it("ответ на загрузку прежнего открытия отбрасывается", async () => {
    const stale = createDeferred<DocumentSharingActionResult>();

    vi.mocked(documentSharingGetAction)
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce({
        status: "success",
        data: { link: null, members: [] },
      });
    renderDialog();
    fireEvent.click(getShareButton());

    let dialog = await screen.findByRole("dialog", { name: "Share document" });

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    dialog = await openDialog();
    stale.resolve({ status: "success", data: SHARED });
    await flush();

    expect(getSwitch(dialog)).not.toBeChecked();
    expect(within(dialog).getByText("Only you have access")).toBeVisible();
  });

  it("Copy link во время Reset неактивна: в буфер ничего, «Saving…» остаётся", async () => {
    const regenerate =
      createDeferred<Awaited<ReturnType<typeof shareLinkRegenerateAction>>>();

    vi.mocked(shareLinkRegenerateAction).mockReturnValueOnce(
      regenerate.promise,
    );

    const dialog = await renderOpen();

    fireEvent.click(within(dialog).getByRole("button", { name: "Reset link" }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Reset link",
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    const copy = within(dialog).getByRole("button", { name: "Copy link" });

    expect(copy).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(copy);
    await flush();

    expect(writeText).not.toHaveBeenCalled();
    expect(getNotice(dialog)).toHaveTextContent("Saving…");

    regenerate.resolve({
      status: "success",
      data: { token: NEW_TOKEN, role: "viewer" },
    });
    await flush();

    expect(copy).toHaveAttribute("aria-disabled", "false");
  });

  it("запрос, бросивший ошибку сразу, не оставляет диалог неактивным", async () => {
    vi.mocked(shareLinkUpdateAction)
      .mockImplementationOnce(() => {
        throw new Error("boom");
      })
      .mockResolvedValueOnce({
        status: "success",
        data: { token: TOKEN, role: "editor" },
      });

    const dialog = await renderOpen();
    const trigger = getLinkRole(dialog);

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(getAlert(dialog)).toHaveTextContent(
      "Something went wrong. Please try again.",
    );
    expect(trigger).toHaveAttribute("aria-disabled", "false");
    expect(getNotice(dialog)).not.toHaveTextContent("Saving…");

    await chooseRole(trigger, "Can edit");
    await flush();

    expect(shareLinkUpdateAction).toHaveBeenCalledTimes(2);
    expect(trigger).toHaveTextContent("Can edit");
  });

  it("участник с ролью из пространства: «Via <space>», Remove только при прямой роли", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: {
        link: null,
        members: [
          {
            userId: "aaaaaaaa-1111-4111-8111-111111111111",
            email: "bob@example.com",
            role: "viewer",
            directRole: null,
            space: {
              id: "bbbbbbbb-1111-4111-8111-111111111111",
              name: "Plans",
            },
          },
          {
            userId: "cccccccc-1111-4111-8111-111111111111",
            email: "eve@example.com",
            role: "editor",
            directRole: "editor",
            space: {
              id: "bbbbbbbb-1111-4111-8111-111111111111",
              name: "Plans",
            },
          },
        ],
      },
    });

    const dialog = await renderOpen();

    expect(within(dialog).getAllByText("Via Plans")).toHaveLength(2);
    expect(
      within(dialog).getByText(/Access comes from the space/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Remove takes away only the role given here/),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Remove bob@example.com" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Remove eve@example.com" }),
    ).toBeInTheDocument();
  });
});

const PUBLISHED_TOKEN = "published-page-token-".padEnd(43, "c");
const PUBLICATION = {
  token: PUBLISHED_TOKEN,
  publishedAt: "2026-11-22T10:00:00.000Z",
  updatedAt: "2026-11-22T10:30:00.000Z",
  isCurrent: true,
};
const PUBLISH_CONFIRMATION =
  "Anyone with the link can read this page without signing in. It shows the document as it is now, with its pictures; comments, history and names are not shown.";

const getPublishSwitch = (dialog: HTMLElement): HTMLElement => {
  return within(dialog).getByRole("switch", { name: "Publish to web" });
};

const answerPublication = (publication: typeof PUBLICATION | null): void => {
  vi.mocked(documentPublicationGetAction).mockResolvedValue({
    status: "success",
    data: { publication },
  });
};

describe("ShareDialog: Publish to web", () => {
  it("has no section when the backend answers 404 (publishing is off)", async () => {
    const dialog = await renderOpen();

    expect(
      within(dialog).queryByRole("switch", { name: "Publish to web" }),
    ).toBeNull();
    expect(documentPublicationGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
  });

  it("says so and offers Try again when the read fails with a 500, then draws the switch", async () => {
    vi.mocked(documentPublicationGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "error",
      message: "Something went wrong",
    });

    const dialog = await renderOpen();

    expect(
      within(dialog).getByText(
        "Couldn't check whether this page is published.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("switch", { name: "Publish to web" }),
    ).toBeNull();

    answerPublication(null);
    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await flush();

    expect(documentPublicationGetAction).toHaveBeenCalledTimes(2);
    expect(documentSharingGetAction).toHaveBeenCalledTimes(1);
    expect(getPublishSwitch(dialog)).not.toBeChecked();
    expect(
      within(dialog).queryByText(
        "Couldn't check whether this page is published.",
      ),
    ).toBeNull();
  });

  it("draws nothing when Try again learns that publishing is off", async () => {
    vi.mocked(documentPublicationGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "unreachable",
      message: "No connection",
    });

    const dialog = await renderOpen();

    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await flush();

    expect(
      within(dialog).queryByText(
        "Couldn't check whether this page is published.",
      ),
    ).toBeNull();
    expect(
      within(dialog).queryByRole("switch", { name: "Publish to web" }),
    ).toBeNull();
  });

  it("publishes after the confirmation and shows only the answer's link and time", async () => {
    answerPublication(null);
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "success",
      data: PUBLICATION,
    });

    const dialog = await renderOpen();

    expect(getPublishSwitch(dialog)).not.toBeChecked();
    expect(
      within(dialog).queryByRole("textbox", { name: "Public link" }),
    ).toBeNull();

    fireEvent.click(getPublishSwitch(dialog));

    const confirmation = await screen.findByRole("alertdialog");

    expect(
      within(confirmation).getByText(PUBLISH_CONFIRMATION),
    ).toBeInTheDocument();
    expect(documentPublicationPublishAction).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Publish" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(getPublishSwitch(dialog)).toBeChecked();
    // The link holds only the token: no email, no name, no document id.
    expect(
      within(dialog).getByRole("textbox", { name: "Public link" }),
    ).toHaveValue(`${window.location.origin}/p/${PUBLISHED_TOKEN}`);
    expect(
      within(dialog).getByText("Published version from 2026-11-22 10:30 UTC"),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("Update published version")).toBeNull();
  });

  it("Cancel in the confirmation sends nothing", async () => {
    answerPublication(null);

    const dialog = await renderOpen();

    fireEvent.click(getPublishSwitch(dialog));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await flush();

    expect(documentPublicationPublishAction).not.toHaveBeenCalled();
    expect(getPublishSwitch(dialog)).not.toBeChecked();
  });

  it("Copy link puts the public link in the clipboard", async () => {
    answerPublication(PUBLICATION);

    const dialog = await renderOpen();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy public link" }),
    );
    await flush();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/p/${PUBLISHED_TOKEN}`,
    );
    expect(getNotice(dialog)).toHaveTextContent("Copied");
  });

  it("isCurrent false: says the document changed and updates the published version", async () => {
    answerPublication({ ...PUBLICATION, isCurrent: false });
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "success",
      data: { ...PUBLICATION, updatedAt: "2026-11-22T11:00:00.000Z" },
    });

    const dialog = await renderOpen();

    expect(
      within(dialog).getByText(
        "The document has changed since it was published",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Update published version" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(
      within(dialog).queryByText(
        "The document has changed since it was published",
      ),
    ).toBeNull();
    expect(
      within(dialog).getByText("Published version from 2026-11-22 11:00 UTC"),
    ).toBeInTheDocument();
  });

  it("unpublishes after the confirmation", async () => {
    answerPublication(PUBLICATION);
    vi.mocked(documentPublicationUnpublishAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    const dialog = await renderOpen();

    fireEvent.click(getPublishSwitch(dialog));

    const confirmation = await screen.findByRole("alertdialog");

    expect(
      within(confirmation).getByText(
        "The link will stop working for good. Publishing again makes a new link.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Unpublish" }),
    );
    await flush();

    expect(documentPublicationUnpublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(getPublishSwitch(dialog)).not.toBeChecked();
    expect(
      within(dialog).queryByRole("textbox", { name: "Public link" }),
    ).toBeNull();
  });

  it("one change at a time: while Update is out every control is aria-disabled and says Saving…", async () => {
    answerPublication({ ...PUBLICATION, isCurrent: false });

    const pending =
      createDeferred<
        Awaited<ReturnType<typeof documentPublicationPublishAction>>
      >();

    vi.mocked(documentPublicationPublishAction).mockReturnValue(
      pending.promise,
    );

    const dialog = await renderOpen();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Update published version" }),
    );
    await flush();

    expect(getPublishSwitch(dialog)).toHaveAttribute("aria-disabled", "true");
    expect(getSwitch(dialog)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("button", { name: "Update published version" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      within(dialog).getByRole("button", { name: "Copy public link" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(getNotice(dialog)).toHaveTextContent("Saving…");

    // A second click and the switch do nothing while it is out.
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Update published version" }),
    );
    fireEvent.click(getPublishSwitch(dialog));
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Copy public link" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(writeText).not.toHaveBeenCalled();

    pending.resolve({
      status: "success",
      data: { ...PUBLICATION, updatedAt: "2026-11-22T11:00:00.000Z" },
    });
    await flush();

    expect(getPublishSwitch(dialog)).toHaveAttribute("aria-disabled", "false");
  });

  it("a refusal is shown in the alert and the section stays as it was", async () => {
    answerPublication(null);
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });

    const dialog = await renderOpen();

    fireEvent.click(getPublishSwitch(dialog));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Publish",
      }),
    );
    await flush();

    expect(getAlert(dialog)).toHaveTextContent(
      "Too many attempts. Try again later.",
    );
    expect(getPublishSwitch(dialog)).not.toBeChecked();
  });
});

// The skeleton the dialog draws while it loads, and the sections the loaded
// dialog has, in order. jsdom lays nothing out: the heights are measured in a
// browser; here the skeleton has to draw the same sections and rows.
const getSkeleton = (dialog: HTMLElement): HTMLElement | null => {
  return dialog.querySelector<HTMLElement>("[data-share-skeleton]");
};

const getSkeletonSections = (dialog: HTMLElement): string[] => {
  return [
    ...(getSkeleton(dialog)?.querySelectorAll<HTMLElement>(
      "[data-share-section]",
    ) ?? []),
  ].map((section) => section.dataset["shareSection"] ?? "");
};

const getLoadedSections = (dialog: HTMLElement): string[] => {
  return [
    ...dialog.querySelectorAll<HTMLElement>(
      "[data-share-section]:not([data-share-skeleton] *)",
    ),
  ].map((section) => section.dataset["shareSection"] ?? "");
};

const getSkeletonRows = (dialog: HTMLElement): string[] => {
  return [
    ...(getSkeleton(dialog)?.querySelectorAll<HTMLElement>(
      "[data-skeleton-row]",
    ) ?? []),
  ].map((row) => row.dataset["skeletonRow"] ?? "");
};

const closeDialog = async (dialog: HTMLElement): Promise<void> => {
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
};

describe("ShareDialog: loading", () => {
  it("draws a skeleton of the loaded sections, says it is loading, and has no spinner", async () => {
    const answer = createDeferred<DocumentSharingActionResult>();

    vi.mocked(documentSharingGetAction).mockReturnValueOnce(answer.promise);
    answerPublication(null);
    renderDialog();
    fireEvent.click(getShareButton());

    const dialog = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "Loading sharing settings…",
    );
    expect(dialog.querySelector("[data-slot='spinner'], .animate-spin")).toBe(
      null,
    );
    // The skeleton is drawing only: a screen reader hears the status.
    expect(getSkeleton(dialog)).toHaveAttribute("aria-hidden", "true");
    // First opening: the common case, the link off, Publish to web off, no
    // members yet.
    expect(getSkeletonSections(dialog)).toEqual([
      "link",
      "publication",
      "members",
    ]);
    expect(getSkeletonRows(dialog)).toEqual([
      "link-switch",
      "publication-switch",
      "members-heading",
      "members-empty",
    ]);

    answer.resolve({ status: "success", data: { link: null, members: [] } });

    await within(dialog).findByRole("heading", { name: "People with access" });

    expect(getSkeleton(dialog)).toBeNull();
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(getLoadedSections(dialog)).toEqual([
      "link",
      "publication",
      "members",
    ]);
  });

  it("on the next opening draws the rows the last load had: the link on, the published page, every member", async () => {
    answerPublication({ ...PUBLICATION, isCurrent: false });
    renderDialog();

    const dialog = await openDialog();
    const loaded = getLoadedSections(dialog);

    await closeDialog(dialog);

    const answer = createDeferred<DocumentSharingActionResult>();

    vi.mocked(documentSharingGetAction).mockReturnValueOnce(answer.promise);
    fireEvent.click(getShareButton());

    const reopened = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(getSkeletonSections(reopened)).toEqual(loaded);
    expect(getSkeletonRows(reopened)).toEqual([
      "link-switch",
      "link-role",
      "link-field",
      "link-reset",
      "publication-switch",
      "publication-field",
      "publication-time",
      "publication-update",
      "members-heading",
      "member",
      "member",
    ]);

    answer.resolve({ status: "success", data: SHARED });

    await within(reopened).findByRole("heading", {
      name: "People with access",
    });

    expect(getSkeleton(reopened)).toBeNull();
  });

  it("draws no Publish to web section when the last load learnt that publishing is off", async () => {
    renderDialog();

    const dialog = await openDialog();

    expect(getLoadedSections(dialog)).toEqual(["link", "members"]);

    await closeDialog(dialog);
    vi.mocked(documentSharingGetAction).mockReturnValueOnce(
      new Promise(() => undefined),
    );
    fireEvent.click(getShareButton());

    const reopened = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(getSkeletonSections(reopened)).toEqual(["link", "members"]);
  });

  it("a failed load keeps the skeleton's room: the skeleton stays, hidden, under the error", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValueOnce({
      status: "error",
      message: FORBIDDEN,
    });
    renderDialog();
    fireEvent.click(getShareButton());

    const dialog = await screen.findByRole("dialog", {
      name: "Share document",
    });

    await within(dialog).findByText(
      `Couldn't load sharing settings. ${FORBIDDEN}`,
    );

    expect(getSkeleton(dialog)).toHaveClass("invisible");
    expect(getSkeletonSections(dialog)).toEqual([
      "link",
      "publication",
      "members",
    ]);
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });
});

describe("ShareDialog: loading skeleton holds no words", () => {
  it("after a load with a space member and a published copy, the next skeleton has only filler", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: {
        link: { token: TOKEN, role: "viewer" },
        members: [
          {
            ...ADA,
            space: {
              id: "bbbbbbbb-1111-4111-8111-111111111111",
              name: "Plans",
            },
          },
        ],
      },
    });
    answerPublication({ ...PUBLICATION, isCurrent: false });
    renderDialog();

    const dialog = await openDialog();

    await closeDialog(dialog);
    vi.mocked(documentSharingGetAction).mockReturnValueOnce(
      new Promise(() => undefined),
    );
    fireEvent.click(getShareButton());

    const reopened = await screen.findByRole("dialog", {
      name: "Share document",
    });
    const text = getSkeleton(reopened)?.textContent ?? "";

    expect(getSkeletonRows(reopened)).toContain("publication-update");
    expect(text).not.toContain("Plans");
    expect(text).not.toContain("ada@example.com");
    expect(text).not.toMatch(/Anyone|published|space|Copy|Reset|Remove/);
    // Filler only: x's and spaces.
    expect(text).toMatch(/^[x ]*$/);
  });

  // React warns about a <div> inside a <p> once per test run, and an earlier
  // test may have drawn the skeleton already: the nesting is checked in the
  // DOM as well as on the console.
  it("renders without a console error and with no block element inside a paragraph", async () => {
    vi.mocked(documentSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });
    answerPublication({ ...PUBLICATION, isCurrent: false });
    renderDialog();

    const dialog = await openDialog();

    await closeDialog(dialog);

    const consoleError = vi.spyOn(console, "error");

    vi.mocked(documentSharingGetAction).mockReturnValueOnce(
      new Promise(() => undefined),
    );
    fireEvent.click(getShareButton());

    const reopened = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(getSkeletonRows(reopened)).toEqual(
      expect.arrayContaining(["publication-time", "members-empty"]),
    );
    expect(
      getSkeleton(reopened)?.querySelector("p div, p p, p ul, p li, p section"),
    ).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
