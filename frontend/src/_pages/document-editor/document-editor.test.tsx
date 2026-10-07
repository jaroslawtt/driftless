import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { closeHistory } from "@tiptap/pm/history";
import { type Editor, type JSONContent } from "@tiptap/react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { type ReactNode } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Y from "yjs";
import {
  DocumentEditorPage,
  generateDocumentEditorMetadata,
  NewDocumentEditorPage,
} from "./document-editor";
import { WEEKLY_PLAN_CONTENT } from "./libs/constants/constants";
import {
  type CollaborationConnection,
  type createCollaborationConnection,
} from "./libs/helpers/create-collaboration-connection.helper";
import { reloadPage } from "./libs/helpers/helpers";
import { type CollaborationConnectionState } from "./libs/types/types";
import NewDocumentRoute from "~/app/documents/new/page";
import {
  documentCreateAction,
  type DocumentSaveResponse,
  documentSharingGetAction,
  documentUpdateAction,
  type DocumentUpdateActionResult,
} from "~/packages/documents/documents";
import { userSignOutAction } from "~/packages/users/users";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
// Один объект на все вызовы, как у настоящего роутера.
const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => router),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  // Как настоящий: пропускает дальше ошибки redirect и notFound, остальные
  // оставляет вызывающему.
  unstable_rethrow: vi.fn((error: unknown) => {
    if (error instanceof Error && error.message.startsWith("NEXT_")) {
      throw error;
    }
  }),
}));

// Действие выхода ходит в backend и удаляет cookie — здесь проверяется только,
// что меню пользователя его предлагает и форма его отправляет.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
}));

// Действия сохранения проверяются в своём тесте (document-actions.test.ts);
// здесь — когда и с чем автосохранение их зовёт и что показывает в ответ.
vi.mock("~/packages/documents/documents", () => ({
  // Ticket берёт соединение, здесь подменённое.
  collaborationTicketAction: vi.fn(),
  documentCreateAction: vi.fn(),
  documentUpdateAction: vi.fn(),
  // Диалог Share проверяется в share-dialog.test.tsx; здесь — что он
  // открывается у владельца и грузит состояние.
  documentSharingGetAction: vi.fn(() =>
    Promise.resolve({ status: "success", data: { link: null, members: [] } }),
  ),
  shareLinkUpdateAction: vi.fn(),
  shareLinkDeleteAction: vi.fn(),
  shareLinkRegenerateAction: vi.fn(),
  documentMemberUpdateAction: vi.fn(),
  documentMemberDeleteAction: vi.fn(),
}));

// jsdom не перезагружает страницу, а location.reload не подменить шпионом.
vi.mock("./libs/helpers/reload-page.helper", () => ({ reloadPage: vi.fn() }));

// Соединение с комнатой проверяется в своём тесте
// (create-collaboration-connection.helper.test.ts); здесь вместо него —
// подделка: connect() сразу «синхронизирует» Y.Doc страницы с комнатой, в
// которой лежит content из GET /documents/:id (как его строит сервер), а
// тест сам двигает состояние соединения (emit).
type FakeConnection = Omit<CollaborationConnection, "provider"> & {
  options: Parameters<typeof createCollaborationConnection>[0];
  emit: (patch: Partial<CollaborationConnectionState>) => void;
};

const room = vi.hoisted(() => ({
  isAutoSync: true,
  // Документ комнаты; null — WEEKLY_PLAN_CONTENT, как в GET по умолчанию.
  content: null as JSONContent | null,
  connections: [] as FakeConnection[],
}));

vi.mock("./libs/helpers/create-collaboration-connection.helper", async () => {
  const shared = await import("@shared/index");
  const { addTrailingParagraph } =
    await import("./libs/helpers/add-trailing-paragraph.helper");
  const { WEEKLY_PLAN_CONTENT: content } =
    await import("./libs/constants/constants");
  const { Awareness } = await import("y-protocols/awareness");

  return {
    createPendingChanges: () => ({ made: 0, confirmed: 0 }),
    createCollaborationConnection: vi.fn(
      (options: FakeConnection["options"]): FakeConnection => {
        let state: CollaborationConnectionState = {
          status: "connecting",
          isSynced: false,
          hasUnconfirmedChanges: false,
          hasChanged: false,
        };
        const emit = (patch: Partial<CollaborationConnectionState>): void => {
          state = { ...state, ...patch };
          options.onStateChange(state);
        };
        const connection: FakeConnection = {
          options,
          emit,
          awareness: new Awareness(options.document),
          connect: vi.fn(() => {
            if (!room.isAutoSync) {
              return;
            }

            shared.documentContentToYXmlFragment(
              shared.documentContentValidationSchema.parse(
                addTrailingParagraph(room.content ?? content),
              ),
              options.document.getXmlFragment(
                shared.COLLABORATION_FRAGMENT_NAME,
              ),
            );
            emit({ status: "saved", isSynced: true });
          }),
          fail: vi.fn((status) => {
            emit({ status });
          }),
          destroy: vi.fn(),
        };

        room.connections.push(connection);

        return connection;
      },
    ),
  };
});

const getConnection = (): FakeConnection => {
  const connection = room.connections.at(-1);

  if (connection === undefined) {
    throw new Error("Соединения нет");
  }

  return connection;
};

const TOKEN = "raw-session-token";

// jsdom не считает геометрию: у Range нет getClientRects, у document нет
// elementFromPoint, а ProseMirror зовёт их, когда прокручивает к курсору после
// focus() — автофокуса нового документа и команд с focus().
beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

const USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "grace@example.com",
  fullName: "Grace Brewster Hopper",
};

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const CREATED_ID = "7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b4a";

const MINUTE = 60_000;

// Документ, как его отдаёт GET /documents/:id. Правили 2 минуты (и немного)
// назад; создан 14 января этого года, так что подпись без года.
const getBackendDocument = (): Record<string, unknown> => ({
  id: DOCUMENT_ID,
  title: "Weekly plan",
  content: WEEKLY_PLAN_CONTENT,
  version: 4,
  createdAt: `${new Date().getUTCFullYear()}-01-14T10:00:00.000Z`,
  updatedAt: new Date(Date.now() - 2 * MINUTE - 5000).toISOString(),
  access: "owner",
});

const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Сколько мс прошло с начала UTC-суток `days` дней назад. Дни в подписях
// считаются по календарю UTC, и такой срок даёт ровно «Yesterday» или
// «3 days ago» в любое время суток.
const sinceUtcDayStart = (days: number): number => {
  return Date.now() - (Math.floor(Date.now() / DAY) - days) * DAY;
};

// Строка списка GET /documents: правили `ago` мс назад. Время считается,
// когда backend отвечает, то есть чуть позже, чем страница берёт «сейчас»,
// поэтому у каждого срока запас от границы подписи.
const getSummary = (
  id: string,
  title: string,
  ago: number,
): Record<string, unknown> => ({
  id,
  title,
  excerpt: "",
  version: 3,
  createdAt: new Date(Date.now() - 30 * DAY).toISOString(),
  updatedAt: new Date(Date.now() - ago).toISOString(),
});

const OTHER_IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
] as const;

// Последние документы пользователя для сайдбара Recent, новые сверху.
// Открытый документ по умолчанию в списке первым.
const getRecentList = (
  { withCurrent }: { withCurrent: boolean } = { withCurrent: true },
): Record<string, unknown> => {
  const others = [
    getSummary(OTHER_IDS[0], "Trip checklist", 2 * HOUR + 10 * MINUTE),
    getSummary(OTHER_IDS[1], "Interview questions", sinceUtcDayStart(1)),
    getSummary(OTHER_IDS[2], "Reading list", sinceUtcDayStart(3)),
  ];
  const items = withCurrent
    ? [getSummary(DOCUMENT_ID, "Weekly plan", 2 * MINUTE + 5000), ...others]
    : others;

  return { items, total: items.length, page: 1, pageSize: 5 };
};

const RECENT_OTHERS = [
  "Trip checklist2 hours ago",
  "Interview questionsYesterday",
  "Reading list3 days ago",
];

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

// Backend страницы: пользователь на /auth/me, последние документы на
// /documents?page=&pageSize= и документ (или 404) на /documents/:id.
const stubBackend = (
  document: null | Record<string, unknown> = getBackendDocument(),
  recentList: Record<string, unknown> = getRecentList(),
): FetchMock => {
  return stubFetch((url) => {
    if (url.endsWith("/auth/me")) {
      return Response.json({ user: USER });
    }

    if (url.includes("/documents?")) {
      return Response.json(recentList);
    }

    return document === null
      ? Response.json({ message: "Document not found" }, { status: 404 })
      : Response.json(document);
  });
};

const pageProperties = (
  id: string,
): Parameters<typeof DocumentEditorPage>[0] => ({
  params: Promise.resolve({ id }),
});

const renderSignedIn = async (): Promise<FetchMock> => {
  const fetchMock = stubBackend();

  render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

  return fetchMock;
};

const getSaveResponse = (
  id: string,
  version: number,
): DocumentSaveResponse => ({
  id,
  version,
  createdAt: "2026-09-25T10:00:00.000Z",
  updatedAt: "2026-09-25T10:00:00.000Z",
});

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: TOKEN } : undefined;
  });
  vi.mocked(documentCreateAction).mockResolvedValue({
    status: "success",
    data: getSaveResponse(CREATED_ID, 1),
  });
  vi.mocked(documentUpdateAction).mockImplementation((id, payload) => {
    return Promise.resolve({
      status: "success",
      data: getSaveResponse(id, payload.version + 1),
    });
  });
});

afterEach(async () => {
  // Размонтирование отправляет несохранённые правки (уход со страницы):
  // это должно случиться до сброса моков, а не в следующем тесте.
  cleanup();
  vi.useRealTimers();
  // Ответ на это сохранение записывает версию в savedVersions: он должен
  // прийти до её очистки, иначе следующий тест увидит свою страницу старой.
  await new Promise((resolve) => setTimeout(resolve, 0));
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  room.isAutoSync = true;
  room.content = null;
  room.connections = [];
  // Создание документа меняет адрес страницы; следующий тест начинает с /.
  window.history.replaceState(null, "", "/");
});

// Строка статуса в верхней панели, как её видно: ход сохранения и проблема
// (alert) в одном месте.
const getSaveStatus = (): HTMLElement => {
  const alert = within(screen.getByRole("banner")).getByRole("alert");

  if (alert.parentElement === null) {
    throw new Error("alert без родителя");
  }

  return alert.parentElement;
};

// Что слышит экранный диктор: проблемы — в alert, «Saved» после проблемы —
// в status.
const getSaveAlert = (): HTMLElement => {
  return within(screen.getByRole("banner")).getByRole("alert");
};

const getSaveAnnouncement = (): HTMLElement => {
  return within(screen.getByRole("banner")).getByRole("status");
};

describe("DocumentEditorPage", () => {
  // Содержимое и поведение редактора проверяет document-workspace.test.tsx;
  // здесь — что страница ставит редактор с документом из backend.
  it("рисует документ из GET /documents/:id: заголовок, подпись, текст", async () => {
    const fetchMock = await renderSignedIn();

    const document = screen.getByRole("article", { name: "Weekly plan" });
    const textbox = await within(document).findByRole("textbox", {
      name: "Document text",
    });

    expect(textbox).toHaveAttribute("contenteditable", "true");
    expect(
      within(textbox).getByRole("heading", { level: 1, name: "Weekly plan" }),
    ).toBeVisible();
    expect(within(textbox).getByText("Edited 2 minutes ago")).toBeVisible();
    expect(
      within(textbox).getByText(/^Three things matter this week/),
    ).toBeVisible();
    expect(within(textbox).getAllByRole("checkbox")).toHaveLength(3);

    const documentRequest = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith(`/documents/${DOCUMENT_ID}`),
    ) as [string, RequestInit] | undefined;

    expect(documentRequest).toBeDefined();
    expect(new Headers(documentRequest?.[1].headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it("сайдбар: открытый документ не среди последних — добавлен сверху", async () => {
    stubBackend(getBackendDocument(), getRecentList({ withCurrent: false }));

    render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

    const links = within(
      screen.getByRole("navigation", { name: "Recent" }),
    ).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Weekly plan2 minutes ago",
      ...RECENT_OTHERS,
    ]);
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(
      links.filter((link) => link.hasAttribute("aria-current")),
    ).toHaveLength(1);
  });

  it("сайдбар: открытый документ в середине списка отмечен на своём месте", async () => {
    const list = getRecentList({ withCurrent: false });

    stubBackend(getBackendDocument(), {
      ...list,
      items: [
        getSummary(OTHER_IDS[0], "Trip checklist", MINUTE / 2),
        getSummary(DOCUMENT_ID, "Weekly plan", 2 * MINUTE + 5000),
      ],
    });

    render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

    const links = within(
      screen.getByRole("navigation", { name: "Recent" }),
    ).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Trip checklistJust now",
      "Weekly plan2 minutes ago",
    ]);
    expect(links[0]).not.toHaveAttribute("aria-current");
    expect(links[1]).toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["500", () => Response.json({ message: "Boom" }, { status: 500 })],
    ["ответ не по схеме", () => Response.json({ items: "none" })],
  ])(
    "список Recent недоступен (%s) — документ открыт, в Recent только он",
    async (_, listResponse) => {
      stubFetch((url) => {
        if (url.endsWith("/auth/me")) {
          return Response.json({ user: USER });
        }

        return url.includes("/documents?")
          ? listResponse()
          : Response.json(getBackendDocument());
      });

      render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

      expect(await screen.findByRole("textbox")).toBeInTheDocument();

      const links = within(
        screen.getByRole("navigation", { name: "Recent" }),
      ).getAllByRole("link");

      expect(links.map((link) => link.textContent)).toEqual([
        "Weekly plan2 minutes ago",
      ]);
      expect(links[0]).toHaveAttribute("aria-current", "page");
    },
  );

  it("неизвестный id при недоступном списке — всё равно notFound", async () => {
    stubFetch((url) => {
      if (url.endsWith("/auth/me")) {
        return Response.json({ user: USER });
      }

      return url.includes("/documents?")
        ? Response.json({ message: "Boom" }, { status: 500 })
        : Response.json({ message: "Document not found" }, { status: 404 });
    });

    await expect(
      DocumentEditorPage(pageProperties(DOCUMENT_ID)),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("404 от backend — notFound", async () => {
    stubBackend(null);

    await expect(
      DocumentEditorPage(pageProperties("weekly-plan")),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("верхняя панель: крошка Documents ведёт на /, Saved, кнопки неактивны", async () => {
    await renderSignedIn();

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });

    expect(
      within(breadcrumb).getByRole("link", { name: "Documents" }),
    ).toHaveAttribute("href", "/");
    expect(within(breadcrumb).getByText("Weekly plan")).toHaveAttribute(
      "aria-current",
      "page",
    );

    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(screen.queryByText("Draft")).toBeNull();
    // Документ открыт только владельцем: его аватар в верхней панели и в
    // подвале сайдбара, и ни с кем он не «shared».
    expect(screen.getAllByText("GH")).toHaveLength(2);
    expect(screen.queryByText(/^Shared with/)).toBeNull();

    // Share у владельца рабочая и открывает диалог (share-dialog.test.tsx);
    // More options пока ничего не делает.
    expect(screen.getByRole("button", { name: "Share" })).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(
      screen.getByRole("button", { name: "More options" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("View only")).toBeNull();

    // Панель форматирования рабочая, как только редактор создан.
    await screen.findByRole("textbox", { name: "Document text" });

    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    const tools = within(toolbar).getAllByRole("button");

    expect(
      tools.map((tool) => tool.getAttribute("aria-label") ?? tool.textContent),
    ).toEqual([
      "Block type: Heading 1",
      "Bold",
      "Italic",
      "Underline",
      "Code",
      "Highlight",
      "Bulleted list",
      "Checklist",
      "Quote",
      "Link",
      "Align left",
      "Align center",
      "Align right",
      "Insert",
      "Table options",
    ]);
    // Курсор в названии: туда блоки не вставляются, Insert неактивна
    // (rich-text/01, «Решения»); Table — вне таблицы (rich-text/05);
    // остальные кнопки работают.
    for (const tool of tools) {
      if (tool.textContent === "Insert" || tool.textContent === "Table") {
        expect(tool).toHaveAttribute("aria-disabled", "true");
      } else {
        expect(tool).not.toHaveAttribute("aria-disabled");
      }
    }
    expect(toolbar.className).not.toContain("text-foreground-400");

    const column = screen
      .getByRole("textbox", { name: "Document text" })
      .closest(".overflow-y-auto");

    expect(column).toHaveClass("pt-11");
    expect(column).not.toHaveClass("pt-14");

    expect(screen.getByText("71 words")).toBeVisible();
    // Без версии: она считает записи комнаты, а не чьи-то сохранения.
    expect(screen.getByText("Created 14 Jan")).toBeVisible();
    expect(screen.queryByText(/version/)).toBeNull();
  });

  it("сайдбар: последние документы из GET /documents, открытый — текущий", async () => {
    const fetchMock = await renderSignedIn();

    expect(
      fetchMock.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.includes("/documents?")),
    ).toEqual(["http://localhost:3001/documents?page=1&pageSize=5"]);

    const recent = screen.getByRole("navigation", { name: "Recent" });
    const links = within(recent).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Weekly plan2 minutes ago",
      ...RECENT_OTHERS,
    ]);

    const [active, ...others] = links;

    expect(active).toHaveAttribute("href", `/documents/${DOCUMENT_ID}`);
    expect(active).toHaveAttribute("aria-current", "page");
    others.forEach((link, index) => {
      expect(link).toHaveAttribute("href", `/documents/${OTHER_IDS[index]}`);
      expect(link).not.toHaveAttribute("aria-current");
      expect(link).not.toHaveAttribute("aria-disabled");
    });

    expect(
      screen.getByRole("link", { name: "New document" }).getAttribute("href"),
    ).toMatch(/^\/documents\/new\?draft=[\da-f-]{36}$/);
    expect(
      screen.getByRole("searchbox", { name: "Search documents" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("подвал сайдбара: пользователь из GET /auth/me и выход из его меню", async () => {
    await renderSignedIn();

    const trigger = screen.getByRole("button", { name: "Grace H." });

    expect(within(trigger).getByText("GH")).toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: "Enter" });

    const menu = await screen.findByRole("menu");

    expect(within(menu).getByText(USER.fullName)).toBeVisible();
    expect(within(menu).getByText(USER.email)).toBeVisible();

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));

    await vi.waitFor(() => {
      expect(userSignOutAction).toHaveBeenCalledOnce();
    });
  });

  // Сначала сессия, потом 404: без входа не видно, какие id существуют.
  it("без cookie — sign-in, а не notFound, и backend не спрашивается", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubBackend(null);

    await expect(
      DocumentEditorPage(pageProperties(DOCUMENT_ID)),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(notFound).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Сессию отозвали на другом устройстве: cookie есть, backend отвечает 401.
  it("с отозванной сессией уводит на /session-expired", async () => {
    stubFetch(() =>
      Response.json({ message: "Authentication required" }, { status: 401 }),
    );

    await expect(
      DocumentEditorPage(pageProperties(DOCUMENT_ID)),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
    expect(cookieStore.delete).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each([
    ["документ есть", getBackendDocument(), "Weekly plan · Syncpad"],
    ["документа нет", null, "Syncpad"],
  ])("заголовок вкладки: %s", async (_case, document, title) => {
    stubBackend(document);

    await expect(
      generateDocumentEditorMetadata(pageProperties(DOCUMENT_ID)),
    ).resolves.toEqual({ title });
  });
});

type EditorElement = HTMLElement & { editor: Editor };

const newDocumentProperties = (
  draft?: string,
): Parameters<typeof NewDocumentEditorPage>[0] => ({
  searchParams: Promise.resolve(draft === undefined ? {} : { draft }),
});

const findEditor = async (): Promise<{
  editor: Editor;
  textbox: HTMLElement;
}> => {
  // Редактор создаётся после маунта: поле появляется не в первом кадре.
  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  return { editor: (textbox as EditorElement).editor, textbox };
};

const renderNewDocument = async (
  draft?: string,
): Promise<{
  editor: Editor;
  textbox: HTMLElement;
  rerenderWithDraft: (next: string) => Promise<void>;
}> => {
  stubFetch((url) =>
    url.includes("/documents?")
      ? Response.json(getRecentList())
      : Response.json({ user: USER }),
  );

  const { rerender } = render(
    await NewDocumentEditorPage(newDocumentProperties(draft)),
  );

  return {
    ...(await findEditor()),
    rerenderWithDraft: async (next) => {
      rerender(await NewDocumentEditorPage(newDocumentProperties(next)));
    },
  };
};

const NEW_DOCUMENT_LINK = /^\/documents\/new\?draft=[\da-f-]{36}$/;

// Колонка с текстом, которая прокручивается: у нового документа свои отступы.
const getColumn = (textbox: HTMLElement): Element | null => {
  return textbox.closest(".overflow-y-auto");
};

const getToolbarTools = (): HTMLElement[] => {
  return within(
    screen.getByRole("toolbar", { name: "Formatting" }),
  ).getAllByRole("button");
};

const getRecentLinks = (): HTMLElement[] => {
  return within(
    screen.getByRole("navigation", { name: "Recent" }),
  ).getAllByRole("link");
};

const getCurrentCrumb = (): HTMLElement => {
  return within(
    screen.getByRole("navigation", { name: "Breadcrumb" }),
  ).getByText((_, element) => element?.getAttribute("aria-current") === "page");
};

const EMPTY_STATE_LABEL = "Or start from a template";

describe("NewDocumentEditorPage", () => {
  // Статический сегмент new выигрывает у [id] по правилам App Router; файл
  // маршрута должен отдавать именно страницу нового документа.
  it("маршрут /documents/new отдаёт страницу нового документа", () => {
    expect(NewDocumentRoute).toBe(NewDocumentEditorPage);
  });

  it("без cookie уводит на sign-in, не спрашивая backend", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(
      NewDocumentEditorPage(newDocumentProperties()),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("пустой документ: плейсхолдеры, курсор в заголовке, панель неактивна, 0 words", async () => {
    const { editor, textbox } = await renderNewDocument();

    const title = within(textbox).getByRole("heading", { level: 1 });
    const body = textbox.children.item(1);

    expect(title).toHaveTextContent("");
    expect(title).toHaveAttribute("data-placeholder", "Untitled");
    expect(title).toHaveClass("is-empty");
    expect(body?.tagName).toBe("P");
    expect(body).toHaveAttribute("data-placeholder", "Start writing");
    expect(body).toHaveClass("is-empty");

    await waitFor(() => {
      expect(editor.isFocused).toBe(true);
    });
    expect(editor.state.selection.$from.parent.type.name).toBe("heading");

    const tools = getToolbarTools();

    expect(tools[0]).toHaveAccessibleName("Block type: Paragraph");
    for (const tool of tools) {
      expect(tool).toHaveAttribute("aria-disabled", "true");
    }
    // Серая, как в макете, — только пока документ пуст.
    expect(
      screen.getByRole("toolbar", { name: "Formatting" }).className,
    ).toContain("[&_button]:text-foreground-400");

    // Свои отступы макета: текст на 56px ниже панели, 10px под заголовком.
    expect(getColumn(textbox)).toHaveClass(
      "pt-14",
      "[&_.document-content>h1]:mb-2.5",
    );

    expect(screen.getByText("0 words")).toBeVisible();
    // Документа ещё нет: ни версии, ни даты создания.
    expect(screen.getByText("Not saved yet")).toBeVisible();
  });

  it("пустой документ: шаблоны и баннер с неактивным Invite", async () => {
    await renderNewDocument();

    const templates = screen.getByRole("group", { name: EMPTY_STATE_LABEL });
    const buttons = within(templates).getAllByRole("button");
    const expected = [
      ["Meeting notes", "Agenda · notes"],
      ["Weekly plan", "Priorities · tasks"],
      ["Spec", "Problem · scope"],
    ] as const;

    // Имя карточки — только название шаблона, разделы — её описание.
    expect(buttons).toHaveLength(expected.length);
    for (const [index, [name, description]] of expected.entries()) {
      expect(buttons[index]).toHaveAccessibleName(name);
      expect(buttons[index]).toHaveAccessibleDescription(description);
      expect(buttons[index]).not.toHaveAttribute("aria-disabled");
    }

    expect(
      screen.getByText(
        "You are the only one here. Invite someone and you will see their cursor as they type.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Invite" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("верхняя панель: Untitled, Draft, пустой статус, аватар пользователя, неактивные кнопки", async () => {
    await renderNewDocument();

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });

    expect(
      within(breadcrumb).getByRole("link", { name: "Documents" }),
    ).toHaveAttribute("href", "/");
    expect(getCurrentCrumb()).toHaveTextContent("Untitled");
    expect(screen.getByText("Draft")).toBeVisible();
    // Сохранять нечего, пока ничего не написано: о черновике говорит Draft.
    expect(getSaveStatus().textContent).toBe("");
    // Аватар в верхней панели и в подвале сайдбара — оба текущего пользователя.
    expect(screen.getAllByText("GH")).toHaveLength(2);
    expect(screen.queryByText(/^Shared with/)).toBeNull();

    // Делиться нечем, пока документа нет: Share появится после создания.
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "More options" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("сайдбар: черновик сверху активен, под ним последние документы, New document — ссылка", async () => {
    await renderNewDocument();

    const links = getRecentLinks();

    expect(links.map((link) => link.textContent)).toEqual([
      "UntitledJust now · draft",
      "Weekly plan2 minutes ago",
      ...RECENT_OTHERS,
    ]);

    const [draft, ...others] = links;

    // Черновик без ?draft= ссылается на свой же адрес.
    expect(draft).toHaveAttribute("href", "/documents/new");
    expect(draft).toHaveAttribute("aria-current", "page");
    expect(others.map((link) => link.getAttribute("href"))).toEqual([
      `/documents/${DOCUMENT_ID}`,
      ...OTHER_IDS.map((id) => `/documents/${id}`),
    ]);
    for (const link of others) {
      expect(link).not.toHaveAttribute("aria-current");
      expect(link).not.toHaveAttribute("aria-disabled");
    }

    expect(
      screen.getByRole("link", { name: "New document" }).getAttribute("href"),
    ).toMatch(NEW_DOCUMENT_LINK);
  });

  // Переход на тот же адрес App Router делает без перемонтирования, поэтому
  // у каждой ссылки New document свой ?draft=, и черновик ключуется по нему.
  it("New document на странице черновика ведёт на новый черновик и сбрасывает его", async () => {
    const { editor, rerenderWithDraft } = await renderNewDocument("first");

    expect(getRecentLinks()[0]).toHaveAttribute(
      "href",
      "/documents/new?draft=first",
    );

    const newDocumentHref = screen
      .getByRole("link", { name: "New document" })
      .getAttribute("href");

    expect(newDocumentHref).toMatch(NEW_DOCUMENT_LINK);
    expect(newDocumentHref).not.toBe("/documents/new?draft=first");

    act(() => {
      editor.commands.insertContent("Q4 planning notes");
    });
    expect(getCurrentCrumb()).toHaveTextContent("Q4 planning notes");
    expect(screen.queryByText(EMPTY_STATE_LABEL)).toBeNull();

    // Тот же черновик (тот же ?draft=) — состояние сохраняется.
    await rerenderWithDraft("first");
    expect(getCurrentCrumb()).toHaveTextContent("Q4 planning notes");

    // Другой ?draft= — всё сначала: заголовок, текст, шаблоны.
    await rerenderWithDraft("second");

    await waitFor(() => {
      expect(getCurrentCrumb()).toHaveTextContent("Untitled");
    });

    const { editor: next } = await findEditor();

    expect(next).not.toBe(editor);
    expect(next.state.doc.textContent).toBe("");
    expect(screen.getByText(EMPTY_STATE_LABEL)).toBeVisible();
    expect(getRecentLinks()[0]).toHaveTextContent("UntitledJust now · draft");
    expect(getRecentLinks()[0]).toHaveAttribute(
      "href",
      "/documents/new?draft=second",
    );
  });

  // jsdom не печатает в contenteditable: текст вводится командой редактора.
  it("ввод заголовка включает панель, скрывает шаблоны и баннер, называет документ", async () => {
    const { editor } = await renderNewDocument();

    await waitFor(() => {
      expect(editor.isFocused).toBe(true);
    });
    act(() => {
      editor.commands.insertContent("Q4 planning notes");
    });

    // Курсор в названии: Insert там неактивна (rich-text/01, «Решения»),
    // Table — вне таблицы (rich-text/05).
    for (const tool of getToolbarTools()) {
      if (tool.textContent === "Insert" || tool.textContent === "Table") {
        expect(tool).toHaveAttribute("aria-disabled", "true");
      } else {
        expect(tool).not.toHaveAttribute("aria-disabled");
      }
    }
    expect(
      screen.getByRole("toolbar", { name: "Formatting" }).className,
    ).not.toContain("text-foreground-400");
    expect(getToolbarTools()[0]).toHaveAccessibleName("Block type: Heading 1");
    expect(screen.queryByText(EMPTY_STATE_LABEL)).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
    expect(screen.getByText("3 words")).toBeVisible();

    expect(getCurrentCrumb()).toHaveTextContent("Q4 planning notes");
    expect(getRecentLinks()[0]).toHaveTextContent(
      "Q4 planning notesJust now · draft",
    );
    expect(
      screen.getByRole("article", { name: "Q4 planning notes" }),
    ).toBeInTheDocument();
  });

  it("ввод в абзац тоже прячет шаблоны; отмена ввода показывает их снова", async () => {
    const { editor } = await renderNewDocument();
    const titleSize = editor.state.doc.firstChild?.nodeSize ?? 0;

    act(() => {
      editor
        .chain()
        .setTextSelection(titleSize + 1)
        .insertContent("Hello")
        .run();
    });

    expect(screen.queryByText(EMPTY_STATE_LABEL)).toBeNull();
    expect(screen.getByText("1 word")).toBeVisible();
    expect(getCurrentCrumb()).toHaveTextContent("Untitled");

    act(() => {
      editor.commands.undo();
    });

    expect(screen.getByText(EMPTY_STATE_LABEL)).toBeVisible();
    expect(screen.getByText("0 words")).toBeVisible();
  });

  // Выделить всё и удалить — ProseMirror оставляет один пустой абзац; первая
  // строка снова становится заголовком с подсказкой Untitled.
  it("выделить всё и удалить возвращает пустой заголовок с подсказкой", async () => {
    const { editor, textbox } = await renderNewDocument();

    act(() => {
      editor.commands.insertContent("Q4 planning notes");
      // Без паузы история склеила бы ввод и удаление в один шаг отмены.
      editor.view.dispatch(closeHistory(editor.state.tr));
    });
    act(() => {
      editor.chain().selectAll().deleteSelection().run();
    });

    const title = within(textbox).getByRole("heading", { level: 1 });

    expect(textbox.children).toHaveLength(2);
    expect(textbox.firstElementChild).toBe(title);
    expect(title).toHaveAttribute("data-placeholder", "Untitled");
    expect(textbox.children.item(1)).toHaveAttribute(
      "data-placeholder",
      "Start writing",
    );
    expect(editor.state.selection.$from.parent.type.name).toBe("heading");
    expect(getCurrentCrumb()).toHaveTextContent("Untitled");
    expect(screen.getByText(EMPTY_STATE_LABEL)).toBeVisible();

    // Отмена возвращает текст одним шагом, вместе с восстановленным заголовком.
    act(() => {
      editor.commands.undo();
    });
    expect(getCurrentCrumb()).toHaveTextContent("Q4 planning notes");
  });

  it.each([
    ["Meeting notes", ["Agenda", "Notes", "Next steps"]],
    ["Weekly plan", ["Priorities", "Notes"]],
    ["Spec", ["Problem", "Scope", "Open questions"]],
  ])(
    "шаблон %s вставляет свои разделы и заполняет пустой заголовок",
    async (name, sections) => {
      const { editor, textbox } = await renderNewDocument();
      const templates = screen.getByRole("group", {
        name: EMPTY_STATE_LABEL,
      });
      const card = within(templates).getByRole("button", { name });

      // Как с клавиатуры: фокус на карточке, потом нажатие. Карточка
      // исчезает, и фокус должен уйти в текст, а не на body. Сначала
      // дожидаемся автофокуса в заголовке, иначе он придёт позже и сам
      // вернёт фокус в текст.
      await waitFor(() => {
        expect(editor.isFocused).toBe(true);
      });
      act(() => {
        card.focus();
      });
      expect(card).toHaveFocus();
      fireEvent.click(card);

      expect(
        within(textbox).getByRole("heading", { level: 1, name }),
      ).toBeVisible();
      expect(
        within(textbox)
          .getAllByRole("heading", { level: 2 })
          .map((heading) => heading.textContent),
      ).toEqual(sections);

      expect(screen.queryByText(EMPTY_STATE_LABEL)).toBeNull();
      expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
      // Table неактивна вне таблицы (rich-text/05), остальные работают.
      for (const tool of getToolbarTools()) {
        if (tool.textContent === "Table") {
          expect(tool).toHaveAttribute("aria-disabled", "true");
        } else {
          expect(tool).not.toHaveAttribute("aria-disabled");
        }
      }

      expect(getCurrentCrumb()).toHaveTextContent(name);
      expect(getRecentLinks()[0]).toHaveTextContent(`${name}Just now · draft`);
      expect(screen.getByRole("article", { name })).toBeInTheDocument();
      await waitFor(() => {
        expect(textbox.contains(document.activeElement)).toBe(true);
      });
      expect(editor.isFocused).toBe(true);
    },
  );
});

// Пауза автосохранения после последней правки.
const AUTOSAVE_DELAY = 1000;

// Таймеры подменяются, когда редактор уже создан: findByRole ждёт его на
// настоящих. Подменяются только setTimeout и clearTimeout — ими пользуется
// автосохранение.
const useAutosaveTimers = (): void => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
};

// Черновик (/documents/new), который первая правка уже создала: дальше он
// сохраняется автосохранением, PATCH'ем. Документ на своей странице правится
// в комнате (ADR-0010) и автосохранения не имеет. Создание отвечает
// DOCUMENT_ID версии 4, как документ из GET.
const renderSavedDraft = async (): Promise<{
  editor: Editor;
  textbox: HTMLElement;
}> => {
  vi.mocked(documentCreateAction).mockResolvedValueOnce({
    status: "success",
    data: getSaveResponse(DOCUMENT_ID, 4),
  });

  const { editor, textbox } = await renderNewDocument();

  useAutosaveTimers();
  type(editor, "Weekly plan");
  await advance(AUTOSAVE_DELAY);
  vi.useRealTimers();
  vi.mocked(documentCreateAction).mockClear();

  return { editor, textbox };
};

// Время вперёд и ответы server actions, которые к этому моменту готовы.
const advance = async (milliseconds: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
};

const type = (editor: Editor, text: string): void => {
  act(() => {
    editor.commands.insertContent(text);
  });
};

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

// Пути объектов и массивов, чей прототип не Object.prototype и не
// Array.prototype: такие React не кодирует в аргументе server action как
// простые данные.
const findNonPlainObjects = (value: unknown, path = "payload"): string[] => {
  if (Array.isArray(value)) {
    const own = Object.getPrototypeOf(value) === Array.prototype ? [] : [path];

    return [
      ...own,
      ...value.flatMap((item, index) => {
        return findNonPlainObjects(item, `${path}.${String(index)}`);
      }),
    ];
  }

  if (typeof value === "object" && value !== null) {
    const own = Object.getPrototypeOf(value) === Object.prototype ? [] : [path];

    return [
      ...own,
      ...Object.entries(value).flatMap(([key, item]) => {
        return findNonPlainObjects(item, `${path}.${key}`);
      }),
    ];
  }

  return [];
};

describe("автосохранение", () => {
  it("без правок ничего не отправляется", async () => {
    await renderSavedDraft();
    useAutosaveTimers();

    await advance(5 * AUTOSAVE_DELAY);

    expect(documentUpdateAction).not.toHaveBeenCalled();
    expect(documentCreateAction).not.toHaveBeenCalled();
    expect(getSaveStatus()).toHaveTextContent("Saved");
  });

  it("правка: через паузу PATCH с текстом и версией, Saving… → Saved, версия из ответа", async () => {
    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "Draft: ");

    expect(getSaveStatus()).toHaveTextContent("Saving…");

    await advance(AUTOSAVE_DELAY - 1);
    expect(documentUpdateAction).not.toHaveBeenCalled();

    await advance(1);
    expect(documentUpdateAction).toHaveBeenCalledExactlyOnceWith(DOCUMENT_ID, {
      title: "Untitled",
      content: editor.getJSON(),
      version: 4,
    });
    expect(getSaveStatus()).toHaveTextContent("Saved");
    // «Saving…» и «Saved» видны, но не объявляются после каждой паузы.
    expect(getSaveAnnouncement()).toBeEmptyDOMElement();
    expect(getSaveAlert()).toBeEmptyDOMElement();
    expect(screen.getByText("Created just now · version 5")).toBeVisible();

    // Следующая правка — с версией из ответа.
    type(editor, "x");
    await advance(AUTOSAVE_DELAY);

    expect(documentUpdateAction).toHaveBeenLastCalledWith(
      DOCUMENT_ID,
      expect.objectContaining({ version: 5 }),
    );
    expect(screen.getByText("Created just now · version 6")).toBeVisible();
  });

  it("пауза объединяет правки в одно сохранение", async () => {
    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "One ");
    await advance(AUTOSAVE_DELAY / 2);
    type(editor, "two ");
    await advance(AUTOSAVE_DELAY / 2);
    type(editor, "three ");
    await advance(AUTOSAVE_DELAY - 1);

    expect(documentUpdateAction).not.toHaveBeenCalled();

    await advance(1);

    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(editor.getText()).toMatch(/^Weekly planOne two three /);
    expect(vi.mocked(documentUpdateAction).mock.calls[0]?.[1].content).toEqual(
      editor.getJSON(),
    );
  });

  it("в полёте один запрос; правки во время него уходят следующим, с новой версией", async () => {
    const first = createDeferred<DocumentUpdateActionResult>();

    vi.mocked(documentUpdateAction).mockReturnValueOnce(first.promise);

    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "One ");
    await advance(AUTOSAVE_DELAY);

    expect(documentUpdateAction).toHaveBeenCalledOnce();

    type(editor, "two ");
    await advance(5 * AUTOSAVE_DELAY);

    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(getSaveStatus()).toHaveTextContent("Saving…");

    await act(async () => {
      first.resolve({
        status: "success",
        data: getSaveResponse(DOCUMENT_ID, 5),
      });
      await first.promise;
    });
    await advance(0);

    expect(documentUpdateAction).toHaveBeenCalledTimes(2);
    expect(documentUpdateAction).toHaveBeenLastCalledWith(DOCUMENT_ID, {
      title: "Untitled",
      content: editor.getJSON(),
      version: 5,
    });
    expect(getSaveStatus()).toHaveTextContent("Saved");
  });

  it("409: сообщение и Reload, сохранение остановлено, текст остаётся в редакторе", async () => {
    vi.mocked(documentUpdateAction).mockResolvedValueOnce({
      status: "conflict",
    });

    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "Mine: ");
    await advance(AUTOSAVE_DELAY);

    expect(getSaveAlert()).toHaveTextContent(
      "Someone else changed this document. Your edits here aren't saved.",
    );
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    type(editor, "more ");
    await advance(5 * AUTOSAVE_DELAY);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await advance(0);

    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(editor.getText()).toMatch(/^Weekly planMine: more /);
    expect(getSaveStatus()).toHaveTextContent(
      "Someone else changed this document. Your edits here aren't saved.",
    );
  });

  it.each([
    [
      "backend недоступен",
      (): Promise<DocumentUpdateActionResult> =>
        Promise.reject(new TypeError("Failed to fetch")),
    ],
    [
      "ответ с ошибкой",
      (): Promise<DocumentUpdateActionResult> =>
        Promise.resolve({ status: "error", message: "Something went wrong" }),
    ],
  ])(
    "%s: Couldn't save и Retry, который отправляет снова",
    async (_case, fail) => {
      vi.mocked(documentUpdateAction).mockImplementationOnce(fail);

      const { editor, textbox } = await renderSavedDraft();

      useAutosaveTimers();
      type(editor, "Mine: ");
      await advance(AUTOSAVE_DELAY);

      expect(getSaveAlert()).toHaveTextContent("Couldn't save");
      expect(getSaveAnnouncement()).toBeEmptyDOMElement();

      // Сама ошибка не повторяется.
      await advance(5 * AUTOSAVE_DELAY);
      expect(documentUpdateAction).toHaveBeenCalledOnce();

      // Как с клавиатуры: фокус на Retry, потом нажатие. Кнопка исчезает,
      // и фокус должен вернуться в текст, а не упасть на body.
      const retry = screen.getByRole("button", { name: "Retry" });

      act(() => {
        retry.focus();
      });
      expect(retry).toHaveFocus();
      fireEvent.click(retry);
      await advance(0);
      // Редактор ставит фокус в следующем кадре.
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });

      expect(textbox.contains(document.activeElement)).toBe(true);
      expect(documentUpdateAction).toHaveBeenCalledTimes(2);
      expect(documentUpdateAction).toHaveBeenLastCalledWith(DOCUMENT_ID, {
        title: "Untitled",
        content: editor.getJSON(),
        version: 4,
      });
      expect(getSaveStatus()).toHaveTextContent("Saved");
      expect(getSaveAlert()).toBeEmptyDOMElement();
      // Конец проблемы объявляется один раз.
      expect(getSaveAnnouncement()).toHaveTextContent("Saved");
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    },
  );

  it.each([
    ["413", "too-large", "This document is too large to save"],
    ["422", "invalid", "This document can't be saved"],
  ] as const)(
    "%s: своё сообщение без Retry; следующая правка отправляет снова",
    async (_code, status, message) => {
      vi.mocked(documentUpdateAction).mockResolvedValueOnce({ status });

      const { editor } = await renderSavedDraft();

      useAutosaveTimers();
      type(editor, "Mine: ");
      await advance(AUTOSAVE_DELAY);

      expect(getSaveAlert()).toHaveTextContent(message);
      expect(screen.queryByText("Couldn't save")).toBeNull();
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

      await advance(5 * AUTOSAVE_DELAY);
      expect(documentUpdateAction).toHaveBeenCalledOnce();

      type(editor, "x");
      await advance(AUTOSAVE_DELAY);

      expect(documentUpdateAction).toHaveBeenCalledTimes(2);
      expect(getSaveStatus()).toHaveTextContent("Saved");
      expect(getSaveAlert()).toBeEmptyDOMElement();
      expect(getSaveAnnouncement()).toHaveTextContent("Saved");
    },
  );

  it("уход со страницы (pagehide) отправляет правку, не дожидаясь паузы", async () => {
    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "Mine: ");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await advance(0);

    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(getSaveStatus()).toHaveTextContent("Saved");
  });

  it("Couldn't save: следующая правка остаётся с ошибкой до паузы, потом отправляет снова", async () => {
    vi.mocked(documentUpdateAction).mockResolvedValueOnce({
      status: "error",
      message: "Something went wrong",
    });

    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "Mine: ");
    await advance(AUTOSAVE_DELAY);

    expect(getSaveAlert()).toHaveTextContent("Couldn't save");

    // Правка после ошибки не заменяет «Couldn't save» на «Saving…»: ошибка
    // видна, пока следующая попытка не началась.
    type(editor, "more ");
    await advance(AUTOSAVE_DELAY - 1);

    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(getSaveAlert()).toHaveTextContent("Couldn't save");
    expect(getSaveStatus()).not.toHaveTextContent("Saving…");

    await advance(1);

    expect(documentUpdateAction).toHaveBeenCalledTimes(2);
    expect(documentUpdateAction).toHaveBeenLastCalledWith(DOCUMENT_ID, {
      title: "Untitled",
      content: editor.getJSON(),
      version: 4,
    });
    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(getSaveAlert()).toBeEmptyDOMElement();
  });

  it("вкладка скрыта (visibilitychange → hidden) — правка уходит, не дожидаясь паузы", async () => {
    const { editor } = await renderSavedDraft();
    let visibility: DocumentVisibilityState = "visible";

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });

    try {
      useAutosaveTimers();
      type(editor, "Mine: ");

      // Вкладка снова видна — это не уход, сохранение ждёт паузу.
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await advance(0);
      expect(documentUpdateAction).not.toHaveBeenCalled();

      visibility = "hidden";
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await advance(0);

      expect(documentUpdateAction).toHaveBeenCalledOnce();
      expect(getSaveStatus()).toHaveTextContent("Saved");
    } finally {
      // Своё свойство убрано — снова видно свойство jsdom из прототипа.
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("уход во время запроса: правки за ним уходят сразу после ответа, без паузы", async () => {
    const first = createDeferred<DocumentUpdateActionResult>();

    vi.mocked(documentUpdateAction).mockReturnValueOnce(first.promise);

    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    type(editor, "One ");
    await advance(AUTOSAVE_DELAY);

    expect(documentUpdateAction).toHaveBeenCalledOnce();

    // Правка во время запроса запускает паузу заново, а уход просит не ждать.
    type(editor, "two ");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });

    await act(async () => {
      first.resolve({
        status: "success",
        data: getSaveResponse(DOCUMENT_ID, 5),
      });
      await first.promise;
    });
    await advance(0);

    expect(documentUpdateAction).toHaveBeenCalledTimes(2);
    expect(documentUpdateAction).toHaveBeenLastCalledWith(DOCUMENT_ID, {
      title: "Untitled",
      content: editor.getJSON(),
      version: 5,
    });
  });

  it("новый документ: первая правка создаёт его и меняет адрес, не пересоздавая редактор", async () => {
    const { editor, textbox } = await renderNewDocument();

    useAutosaveTimers();
    type(editor, "Q4 planning");

    const caret = editor.state.selection.from;

    await advance(AUTOSAVE_DELAY);

    expect(documentCreateAction).toHaveBeenCalledExactlyOnceWith({
      title: "Untitled",
      content: editor.getJSON(),
    });
    expect(window.location.pathname).toBe(`/documents/${CREATED_ID}`);

    // Та же страница: то же поле, тот же экземпляр редактора, курсор на месте.
    expect(screen.getByRole("textbox", { name: "Document text" })).toBe(
      textbox,
    );
    expect((textbox as EditorElement).editor).toBe(editor);
    expect(editor.isDestroyed).toBe(false);
    expect(editor.state.selection.from).toBe(caret);
    expect(editor.getText()).toMatch(/^Q4 planning/);

    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(screen.queryByText("Draft")).toBeNull();
    expect(screen.getByText("Created just now · version 1")).toBeVisible();

    // Следующие правки — PATCH созданного документа.
    type(editor, " notes");
    await advance(AUTOSAVE_DELAY);

    expect(documentCreateAction).toHaveBeenCalledOnce();
    expect(documentUpdateAction).toHaveBeenCalledExactlyOnceWith(CREATED_ID, {
      title: "Untitled",
      content: editor.getJSON(),
      version: 1,
    });
  });

  // ProseMirror создаёт attrs узлов и меток через Object.create(null), и
  // getJSON() отдаёт их как есть. Кодирование аргументов server action в
  // React не считает такой объект простым и шлёт его временной ссылкой: на
  // сервере attrs приходят функцией, и схема отвечает 422 — «This document
  // can't be saved» у любого документа с заголовком, списком или ссылкой.
  it("payload сохранения — простой JSON: у каждого объекта прототип Object.prototype", async () => {
    const { editor } = await renderNewDocument();

    useAutosaveTimers();
    // Заголовок документа — heading с attrs { level }.
    type(editor, "Q4 planning");
    await advance(AUTOSAVE_DELAY);

    const created = vi.mocked(documentCreateAction).mock.calls[0]?.[0];

    expect(created?.content).toEqual(editor.getJSON());
    expect(findNonPlainObjects(created)).toEqual([]);

    // Шаблон (setContent), нумерованный список, отметка задачи и ссылка.
    act(() => {
      editor.commands.setContent(WEEKLY_PLAN_CONTENT);
      editor.commands.insertContent([
        {
          type: "orderedList",
          attrs: { start: 3 },
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Third" }],
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "site",
              marks: [{ type: "link", attrs: { href: "https://example.com" } }],
            },
          ],
        },
      ]);
    });
    await advance(AUTOSAVE_DELAY);

    const updated = vi.mocked(documentUpdateAction).mock.calls[0]?.[1];

    expect(updated?.content).toEqual(editor.getJSON());
    expect(JSON.stringify(updated)).toMatch(/"start":3/);
    expect(JSON.stringify(updated)).toMatch(/"checked":/);
    expect(JSON.stringify(updated)).toMatch(/"href":"https:\/\/example.com"/);
    expect(findNonPlainObjects(updated)).toEqual([]);
  });

  it("новый документ: шаблон тоже правка — создаёт документ", async () => {
    const { editor } = await renderNewDocument();

    useAutosaveTimers();
    fireEvent.click(
      within(screen.getByRole("group", { name: EMPTY_STATE_LABEL })).getByRole(
        "button",
        { name: "Spec" },
      ),
    );
    await advance(AUTOSAVE_DELAY);

    expect(documentCreateAction).toHaveBeenCalledOnce();
    expect(vi.mocked(documentCreateAction).mock.calls[0]?.[0].content).toEqual(
      editor.getJSON(),
    );
    expect(editor.getText()).toMatch(/^Spec/);
  });

  it("новый документ без правок не создаётся", async () => {
    await renderNewDocument();
    useAutosaveTimers();

    await advance(5 * AUTOSAVE_DELAY);

    expect(documentCreateAction).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/");
  });

  // Переход на другую страницу приложения размонтирует редактор: несохранённое
  // уходит сразу, а адрес уже открытой страницы не трогается.
  it("новый документ: уход до паузы создаёт документ, но адрес не меняет", async () => {
    const { editor } = await renderNewDocument();

    useAutosaveTimers();
    type(editor, "Q4 planning");
    cleanup();
    await advance(0);

    expect(documentCreateAction).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe("/");
  });

  // Back/Forward достаёт страницу из кэша роутера в памяти — с текстом и
  // версией первого рендера. PATCH оттуда ушёл бы со старой версией, и
  // собственное сохранение вкладки вернулось бы 409 «Someone else changed
  // this document».
  // Back на запись, адрес которой черновик сам заменил после создания:
  // роутер отдаёт пустой черновик по адресу документа.
  it("Back: черновик по адресу /documents/<id> перезагружается, на /documents/new — нет", async () => {
    window.history.replaceState(null, "", "/documents/new");
    await renderNewDocument();

    expect(reloadPage).not.toHaveBeenCalled();

    cleanup();
    window.history.replaceState(null, "", `/documents/${CREATED_ID}`);
    await renderNewDocument();

    expect(reloadPage).toHaveBeenCalledOnce();
  });

  // beforeunload с preventDefault — браузер спрашивает, уходить ли.
  const isLeavingStopped = (): boolean => {
    const event = new Event("beforeunload", { cancelable: true });

    window.dispatchEvent(event);

    return event.defaultPrevented;
  };

  it("beforeunload предупреждает, пока правка ждёт, сохраняется или не сохранилась; после Saved — нет", async () => {
    const first = createDeferred<DocumentUpdateActionResult>();

    vi.mocked(documentUpdateAction).mockReturnValueOnce(first.promise);

    const { editor } = await renderSavedDraft();

    useAutosaveTimers();
    expect(isLeavingStopped()).toBe(false);

    type(editor, "Mine: ");
    expect(isLeavingStopped()).toBe(true);

    await advance(AUTOSAVE_DELAY);
    expect(documentUpdateAction).toHaveBeenCalledOnce();
    expect(isLeavingStopped()).toBe(true);

    await act(async () => {
      first.resolve({ status: "error", message: "Something went wrong" });
      await first.promise;
    });
    await advance(0);

    expect(getSaveStatus()).toHaveTextContent("Couldn't save");
    expect(isLeavingStopped()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await advance(0);

    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(isLeavingStopped()).toBe(false);
  });

  // После 409 или потери права на правку текст в редакторе — единственная
  // копия правок: случайное закрытие вкладки спрашивает. Reload в статусе —
  // выбор пользователя их бросить, он перезагружает без вопроса.
  it.each([
    ["409", "conflict", "Someone else changed this document."],
    [
      "403/404",
      "forbidden",
      "You no longer have access to edit this document.",
    ],
  ] as const)(
    "%s: beforeunload предупреждает; Reload снимает вопрос и перезагружает",
    async (_code, status, message) => {
      vi.mocked(documentUpdateAction).mockResolvedValueOnce({ status });

      const { editor } = await renderSavedDraft();

      useAutosaveTimers();
      type(editor, "Mine: ");
      await advance(AUTOSAVE_DELAY);

      expect(getSaveStatus()).toHaveTextContent(message);
      expect(isLeavingStopped()).toBe(true);

      type(editor, "more ");
      await advance(AUTOSAVE_DELAY);

      expect(isLeavingStopped()).toBe(true);
      expect(reloadPage).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Reload" }));

      expect(reloadPage).toHaveBeenCalledOnce();
      expect(isLeavingStopped()).toBe(false);
      // Перезагрузку остановили (Stop): страница осталась, и следующее
      // закрытие снова спрашивает.
      expect(isLeavingStopped()).toBe(true);
    },
  );

  it.each([
    ["413", "too-large"],
    ["422", "invalid"],
  ] as const)(
    "%s: следующая правка ещё может сохраниться — beforeunload предупреждает",
    async (_code, status) => {
      vi.mocked(documentUpdateAction).mockResolvedValueOnce({ status });

      const { editor } = await renderSavedDraft();

      useAutosaveTimers();
      type(editor, "Mine: ");
      await advance(AUTOSAVE_DELAY);

      expect(documentUpdateAction).toHaveBeenCalledOnce();
      expect(isLeavingStopped()).toBe(true);
    },
  );

  it("новый документ: после создания пункт Recent ведёт на /documents/<id> и больше не черновик", async () => {
    const { editor } = await renderNewDocument();
    const [draft] = getRecentLinks();

    expect(draft).toHaveAttribute("href", "/documents/new");
    expect(draft).toHaveTextContent("Just now · draft");

    useAutosaveTimers();
    type(editor, "Q4 planning");
    await advance(AUTOSAVE_DELAY);

    const [created] = getRecentLinks();

    expect(created).toHaveAttribute("href", `/documents/${CREATED_ID}`);
    expect(created).toHaveAttribute("aria-current", "page");
    expect(created).toHaveTextContent("Just now");
    expect(created).not.toHaveTextContent("draft");
  });
});

// Документ с пустым заголовком и пустой строкой под ним: у редактируемого на
// них подсказки «Untitled» и «Start writing».
const EMPTY_TITLE_CONTENT = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 } },
    { type: "paragraph" },
    { type: "paragraph", content: [{ type: "text", text: "Body" }] },
  ],
};

const renderWithAccess = async (
  access: "editor" | "owner" | "viewer",
  content: JSONContent = WEEKLY_PLAN_CONTENT,
): Promise<{ editor: Editor; textbox: HTMLElement }> => {
  room.content = content;
  // Чужой документ не среди собственных последних документов пользователя.
  stubBackend(
    { ...getBackendDocument(), content, access },
    getRecentList({ withCurrent: false }),
  );
  render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

  return findEditor();
};

describe("роль в редакторе (ADR-0008)", () => {
  it("viewer: только чтение, без панели и Share, View only вместо статуса", async () => {
    const { editor, textbox } = await renderWithAccess("viewer");

    expect(editor.isEditable).toBe(false);
    expect(textbox).toHaveAttribute("contenteditable", "false");
    expect(textbox).toHaveAttribute("aria-readonly", "true");
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();

    const banner = screen.getByRole("banner");

    expect(within(banner).getByText("View only")).toBeVisible();
    // Статуса сохранения нет: страница ничего не сохраняет.
    expect(within(banner).queryByRole("alert")).toBeNull();
    expect(within(banner).queryByText("Saved")).toBeNull();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(screen.getByText("Created 14 Jan")).toBeVisible();

    // Сайдбар: открытого документа нет среди своих — он сверху и отмечен.
    const links = getRecentLinks();

    expect(links[0]).toHaveTextContent("Weekly plan2 minutes ago");
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(links.slice(1).map((link) => link.textContent)).toEqual(
      RECENT_OTHERS,
    );
  });

  it("viewer: команда редактора не меняет ни текст, ни Y.Doc; уход и размонтирование не шлют ничего", async () => {
    const { editor } = await renderWithAccess("viewer");
    const fragment = getConnection().options.document.getXmlFragment("default");
    const before = fragment.toString();

    useAutosaveTimers();
    // Команды Tiptap работают и в режиме чтения; с Collaboration правка
    // ушла бы в Y.Doc и на сервер — CollaborationReadOnly её отбрасывает.
    type(editor, "Mine: ");
    expect(editor.getText()).toMatch(/^Weekly plan/);
    expect(fragment.toString()).toBe(before);

    await advance(5 * AUTOSAVE_DELAY);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    cleanup();
    await advance(AUTOSAVE_DELAY);

    expect(documentUpdateAction).not.toHaveBeenCalled();
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("viewer: без подсказок Untitled / Start writing, у editor они есть", async () => {
    const { textbox } = await renderWithAccess("viewer", EMPTY_TITLE_CONTENT);

    expect(textbox.querySelector("[data-placeholder]")).toBeNull();

    cleanup();

    const { textbox: editable } = await renderWithAccess(
      "editor",
      EMPTY_TITLE_CONTENT,
    );

    expect(
      [...editable.querySelectorAll("[data-placeholder]")].map((element) =>
        element.getAttribute("data-placeholder"),
      ),
    ).toEqual(["Untitled", "Start writing"]);
  });

  it("editor: панель и правка в комнате, как у владельца, Share нет", async () => {
    const { editor, textbox } = await renderWithAccess("editor");

    expect(textbox).toHaveAttribute("contenteditable", "true");
    expect(textbox).not.toHaveAttribute("aria-readonly");
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(screen.queryByText("View only")).toBeNull();
    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(getConnection().options).toMatchObject({
      documentId: DOCUMENT_ID,
      access: "editor",
    });

    useAutosaveTimers();
    type(editor, "Theirs: ");
    await advance(5 * AUTOSAVE_DELAY);

    expect(
      getConnection().options.document.getXmlFragment("default").toString(),
    ).toContain("Theirs: ");
    expect(documentUpdateAction).not.toHaveBeenCalled();
  });

  it("owner: Share открывает диалог, который грузит состояние доступа", async () => {
    await renderWithAccess("owner");

    fireEvent.click(screen.getByRole("button", { name: "Share" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Share document",
    });

    expect(
      await within(dialog).findByText("Only you have access"),
    ).toBeVisible();
    expect(documentSharingGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
  });

  it("новый документ: Share появляется, когда первая правка его создала", async () => {
    const { editor } = await renderNewDocument();

    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();

    useAutosaveTimers();
    type(editor, "Q4 planning");
    await advance(AUTOSAVE_DELAY);

    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await advance(0);

    expect(documentSharingGetAction).toHaveBeenCalledExactlyOnceWith(
      CREATED_ID,
    );
  });

  // Мягкая навигация (router.refresh, переход по ссылке) приносит тот же
  // документ с другой ролью: страница перерисовывается, а не монтируется
  // заново, и без ключа по роли остались бы прежние saver и редактор.
  const rerenderWithAccess = async (
    rerender: (element: ReactNode) => void,
    access: "editor" | "viewer",
  ): Promise<{ editor: Editor; textbox: HTMLElement }> => {
    stubBackend(
      { ...getBackendDocument(), access },
      getRecentList({ withCurrent: false }),
    );
    rerender(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

    return findEditor();
  };

  it("смена роли viewer → editor на той же странице: новое соединение, панель есть, правка уходит в Y.Doc", async () => {
    stubBackend(
      { ...getBackendDocument(), access: "viewer" },
      getRecentList({ withCurrent: false }),
    );

    const { rerender } = render(
      await DocumentEditorPage(pageProperties(DOCUMENT_ID)),
    );

    await findEditor();
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();

    const viewerConnection = getConnection();
    const { editor, textbox } = await rerenderWithAccess(rerender, "editor");

    expect(viewerConnection.destroy).toHaveBeenCalledOnce();
    expect(getConnection()).not.toBe(viewerConnection);
    expect(getConnection().options.access).toBe("editor");
    expect(textbox).toHaveAttribute("contenteditable", "true");
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    expect(screen.queryByText("View only")).toBeNull();

    type(editor, "Now mine: ");

    expect(
      getConnection().options.document.getXmlFragment("default").toString(),
    ).toContain("Now mine: ");
    expect(documentUpdateAction).not.toHaveBeenCalled();
  });

  it("смена роли editor → viewer на той же странице: только чтение, правка не уходит", async () => {
    stubBackend(
      { ...getBackendDocument(), access: "editor" },
      getRecentList({ withCurrent: false }),
    );

    const { rerender } = render(
      await DocumentEditorPage(pageProperties(DOCUMENT_ID)),
    );

    await findEditor();
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeVisible();

    const { editor, textbox } = await rerenderWithAccess(rerender, "viewer");
    const fragment = getConnection().options.document.getXmlFragment("default");
    const before = fragment.toString();

    expect(getConnection().options.access).toBe("viewer");
    expect(textbox).toHaveAttribute("contenteditable", "false");
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();
    expect(screen.getByText("View only")).toBeVisible();

    type(editor, "Not saved: ");

    expect(fragment.toString()).toBe(before);
    expect(documentUpdateAction).not.toHaveBeenCalled();
  });

  it("участника удалили во время работы (4403): своё сообщение и Reload, без Retry, редактор только для чтения", async () => {
    const { editor, textbox } = await renderWithAccess("editor");

    act(() => {
      getConnection().emit({ status: "access-revoked" });
    });

    expect(getSaveAlert()).toHaveTextContent(
      "You no longer have access to this document.",
    );
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(editor.isEditable).toBe(false);
    expect(textbox).toHaveAttribute("aria-readonly", "true");
    expect(documentUpdateAction).not.toHaveBeenCalled();
  });

  it("ticket принёс другую роль — страница перерисовывается (router.refresh)", async () => {
    await renderWithAccess("editor");

    getConnection().options.onAccessChange();

    expect(router.refresh).toHaveBeenCalledOnce();
  });

  // documentCreateAction отдаёт 403/404 на POST как обычную ошибку: у
  // создания нет документа, доступ к которому можно потерять.
  it("новый документ: ошибка создания (в том числе 404) — Couldn't save и Retry, не Reload", async () => {
    vi.mocked(documentCreateAction).mockResolvedValueOnce({
      status: "error",
      message: "Document not found",
    });

    const { editor } = await renderNewDocument();

    useAutosaveTimers();
    type(editor, "Q4 planning");
    await advance(AUTOSAVE_DELAY);

    expect(getSaveAlert()).toHaveTextContent("Couldn't save");
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });
});

describe("совместная правка (ADR-0010)", () => {
  const isLeavingStopped = (): boolean => {
    const event = new Event("beforeunload", { cancelable: true });

    window.dispatchEvent(event);

    return event.defaultPrevented;
  };

  it("до первой синхронизации — статичный текст и Connecting…; после — редактор на Y.Doc с тем же текстом", async () => {
    room.isAutoSync = false;
    stubBackend();
    render(await DocumentEditorPage(pageProperties(DOCUMENT_ID)));

    const connection = getConnection();

    expect(connection.connect).toHaveBeenCalledOnce();
    expect(getSaveStatus()).toHaveTextContent("Connecting…");
    expect(screen.queryByRole("textbox", { name: "Document text" })).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Weekly plan" }),
    ).toBeVisible();
    expect(screen.getByText("71 words")).toBeVisible();
    // Панель уже на месте, неактивная, как до маунта редактора.
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeVisible();

    room.isAutoSync = true;
    act(() => {
      connection.connect();
    });

    const { editor } = await findEditor();

    expect(editor.getText()).toMatch(/^Weekly plan/);
    expect(screen.getByText("71 words")).toBeVisible();
    expect(getSaveStatus()).toHaveTextContent("Saved");
  });

  it("правка уходит в Y.Doc, а не в PATCH; Saving… пока сервер не подтвердил, потом Saved и «Edited just now»", async () => {
    const { editor, textbox } = await renderSignedIn().then(findEditor);
    const connection = getConnection();

    type(editor, "Live: ");

    expect(
      connection.options.document.getXmlFragment("default").toString(),
    ).toContain("Live: ");

    act(() => {
      connection.emit({
        status: "saving",
        hasUnconfirmedChanges: true,
        hasChanged: true,
      });
    });

    expect(getSaveStatus()).toHaveTextContent("Saving…");
    expect(within(textbox).getByText("Edited just now")).toBeVisible();
    expect(isLeavingStopped()).toBe(true);

    act(() => {
      connection.emit({ status: "saved", hasUnconfirmedChanges: false });
    });

    expect(getSaveStatus()).toHaveTextContent("Saved");
    expect(getSaveAnnouncement()).toBeEmptyDOMElement();
    expect(isLeavingStopped()).toBe(false);
    expect(documentUpdateAction).not.toHaveBeenCalled();
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("Offline — проблема в alert, редактор работает; Saved после неё объявляется", async () => {
    const { editor } = await renderSignedIn().then(findEditor);

    act(() => {
      getConnection().emit({ status: "offline", hasUnconfirmedChanges: true });
    });

    expect(getSaveAlert()).toHaveTextContent(
      "Offline — changes will sync when you reconnect",
    );
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    expect(editor.isEditable).toBe(true);
    expect(isLeavingStopped()).toBe(true);

    act(() => {
      getConnection().emit({ status: "saved", hasUnconfirmedChanges: false });
    });

    expect(getSaveAlert()).toBeEmptyDOMElement();
    expect(getSaveAnnouncement()).toHaveTextContent("Saved");
  });

  it.each([
    ["access-revoked", "You no longer have access to this document."],
    ["invalid-change", "This change couldn't be saved."],
    ["schema-mismatch", "A new version is available."],
    ["deleted", "This document was deleted."],
    ["too-large", "This document is too large to save."],
    ["reloaded-elsewhere", "This document was reloaded elsewhere."],
    ["unavailable", "This document is no longer available to you."],
    ["cannot-open", "This document can't be opened for editing."],
    ["protocol-conflict", "This document was changed elsewhere."],
    [
      "rate-limited",
      "Too many changes at once. Your latest edits may not be saved.",
    ],
    ["closed", "The connection to this document was closed."],
    ["access-changed", "Your access to this document changed."],
  ] as const)(
    "%s — сообщение, Reload без вопроса, редактор только для чтения",
    async (status, message) => {
      const { editor, textbox } = await renderSignedIn().then(findEditor);

      act(() => {
        getConnection().emit({ status, hasUnconfirmedChanges: true });
      });

      expect(getSaveAlert()).toHaveTextContent(message);
      expect(editor.isEditable).toBe(false);
      expect(textbox).toHaveAttribute("aria-readonly", "true");
      expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();
      // Неподтверждённые правки — единственная копия: закрытие спрашивает.
      expect(isLeavingStopped()).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "Reload" }));

      expect(reloadPage).toHaveBeenCalledOnce();
      // Перезагрузка, которую начал Reload, проходит без вопроса.
      expect(isLeavingStopped()).toBe(false);
    },
  );

  it("viewer: конечное состояние показывает сообщение и Reload рядом с View only", async () => {
    await renderWithAccess("viewer");

    expect(within(screen.getByRole("banner")).queryByRole("alert")).toBeNull();

    act(() => {
      getConnection().emit({ status: "deleted" });
    });

    expect(getSaveAlert()).toHaveTextContent("This document was deleted.");
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.getByText("View only")).toBeVisible();
  });

  it("проверка содержимого редактора (contentError) останавливает соединение", async () => {
    const { editor } = await renderSignedIn().then(findEditor);

    act(() => {
      editor.emit("contentError", {
        editor,
        error: new Error("Invalid content"),
        disableCollaboration: () => undefined,
      });
    });

    expect(getConnection().fail).toHaveBeenCalledExactlyOnceWith(
      "content-error",
    );
    expect(getSaveAlert()).toHaveTextContent(
      "This document has content this page can't show.",
    );
    expect(editor.isEditable).toBe(false);
  });

  it("удалённая правка, которую схема редактора не держит, останавливает соединение (enableContentCheck)", async () => {
    const { editor } = await renderSignedIn().then(findEditor);
    const { document: doc } = getConnection().options;
    const block = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();

    // Код и жирный на одном тексте: ProseMirror держит рядом с code никакую
    // другую метку. Узел y-tiptap строит (createChecked меток не сводит),
    // а doc.check() отвергает набор меток.
    text.insert(0, "Mixed", { code: {}, bold: {} });
    block.insert(0, [text]);
    act(() => {
      doc.transact(() => {
        doc.getXmlFragment("default").insert(1, [block]);
      }, "server");
    });

    expect(getConnection().fail).toHaveBeenCalledExactlyOnceWith(
      "content-error",
    );
    expect(editor.isEditable).toBe(false);
  });

  it("уход со страницы закрывает соединение", async () => {
    await renderSignedIn().then(findEditor);

    const connection = getConnection();

    cleanup();

    expect(connection.destroy).toHaveBeenCalledOnce();
  });
});
