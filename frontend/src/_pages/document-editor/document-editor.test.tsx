import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { closeHistory } from "@tiptap/pm/history";
import { type Editor } from "@tiptap/react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  DocumentEditorPage,
  generateDocumentEditorMetadata,
  NewDocumentEditorPage,
} from "./document-editor";
import NewDocumentRoute from "~/app/documents/new/page";
import { userSignOutAction } from "~/packages/users/users";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

// Действие выхода ходит в backend и удаляет cookie — здесь проверяется только,
// что меню пользователя его предлагает и форма его отправляет.
vi.mock("~/packages/users/users", () => ({
  userSignOutAction: vi.fn(() => Promise.resolve()),
}));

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

// Инициалы не совпадают с участниками документа (YB, MK), иначе проверка
// подвала сайдбара нашла бы аватар из верхней панели.
const USER = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  email: "grace@example.com",
  fullName: "Grace Brewster Hopper",
};

const cookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};

const stubFetch = (response: () => Response): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(() => Promise.resolve(response()));

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const pageProperties = (
  id: string,
): Parameters<typeof DocumentEditorPage>[0] => ({
  params: Promise.resolve({ id }),
});

const renderSignedIn = async (
  id = "weekly-plan",
): Promise<ReturnType<typeof vi.fn>> => {
  const fetchMock = stubFetch(() => Response.json({ user: USER }));

  render(await DocumentEditorPage(pageProperties(id)));

  return fetchMock;
};

beforeEach(() => {
  vi.mocked(cookies).mockResolvedValue(
    cookieStore as unknown as Awaited<ReturnType<typeof cookies>>,
  );
  cookieStore.get.mockImplementation((name: string) => {
    return name === "session" ? { name, value: TOKEN } : undefined;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("DocumentEditorPage", () => {
  // Содержимое и поведение редактора проверяет document-workspace.test.tsx;
  // здесь — что страница ставит редактор с документом по id.
  it("рисует документ в редакторе: заголовок, подпись, текст", async () => {
    await renderSignedIn();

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
  });

  it("неизвестный id — notFound", async () => {
    stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("product-roadmap-q4")),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("верхняя панель: крошка Documents ведёт на /, кнопки неактивны", async () => {
    await renderSignedIn();

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });

    expect(
      within(breadcrumb).getByRole("link", { name: "Documents" }),
    ).toHaveAttribute("href", "/");
    expect(within(breadcrumb).getByText("Weekly plan")).toHaveAttribute(
      "aria-current",
      "page",
    );

    expect(screen.getByText("Saved")).toBeVisible();
    expect(
      screen.getByText("Shared with Yaroslav B. and Maria K."),
    ).toBeInTheDocument();

    for (const name of ["Share", "More options"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }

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
      "Bulleted list",
      "Checklist",
      "Quote",
      "Link",
    ]);
    for (const tool of tools) {
      expect(tool).not.toHaveAttribute("aria-disabled");
    }
    expect(toolbar.className).not.toContain("text-foreground-400");
    expect(
      within(toolbar).getByRole("button", { name: "Bold" }),
    ).toHaveAttribute("aria-pressed", "false");

    const column = screen
      .getByRole("textbox", { name: "Document text" })
      .closest(".overflow-y-auto");

    expect(column).toHaveClass("pt-11");
    expect(column).not.toHaveClass("pt-14");

    expect(screen.getByText("71 words")).toBeVisible();
    expect(screen.getByText("Created 14 Sep")).toBeVisible();
  });

  it("сайдбар: Recent с активным Weekly plan, остальное неактивно, New document — ссылка", async () => {
    await renderSignedIn();

    const recent = screen.getByRole("navigation", { name: "Recent" });
    const links = within(recent).getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Weekly plan2 min ago",
      "Interview questionsYesterday",
      "Reading listTuesday",
      "Trip checklist12 Sep",
    ]);

    const [active, ...inactive] = links;

    expect(active).toHaveAttribute("href", "/documents/weekly-plan");
    expect(active).toHaveAttribute("aria-current", "page");
    for (const link of inactive) {
      expect(link).toHaveAttribute("aria-disabled", "true");
      expect(link).not.toHaveAttribute("href");
    }

    expect(
      screen.getByRole("link", { name: "New document" }).getAttribute("href"),
    ).toMatch(/^\/documents\/new\?draft=[\da-f-]{36}$/);
    expect(
      screen.getByRole("searchbox", { name: "Search documents" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("подвал сайдбара: пользователь из GET /auth/me и выход из его меню", async () => {
    const fetchMock = await renderSignedIn();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];

    expect(url).toMatch(/\/auth\/me$/);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${TOKEN}`,
    );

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
  it("неизвестный id без cookie — sign-in, а не notFound", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("no-such-document")),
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
      DocumentEditorPage(pageProperties("weekly-plan")),
    ).rejects.toThrow("NEXT_REDIRECT /session-expired");
    expect(cookieStore.delete).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each([
    ["weekly-plan", "Weekly plan · Syncpad"],
    ["no-such-document", "Syncpad"],
  ])("заголовок вкладки для %s — %s", async (id, title) => {
    await expect(
      generateDocumentEditorMetadata(pageProperties(id)),
    ).resolves.toEqual({ title });
  });

  it("без cookie уводит на sign-in, не спрашивая backend", async () => {
    cookieStore.get.mockReturnValue(undefined);
    const fetchMock = stubFetch(() => Response.json({ user: USER }));

    await expect(
      DocumentEditorPage(pageProperties("weekly-plan")),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fetchMock).not.toHaveBeenCalled();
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
  stubFetch(() => Response.json({ user: USER }));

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
    expect(screen.getByText("Created just now · version 1")).toBeVisible();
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

  it("верхняя панель: Untitled, Draft, Saved, аватар пользователя, неактивные кнопки", async () => {
    await renderNewDocument();

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });

    expect(
      within(breadcrumb).getByRole("link", { name: "Documents" }),
    ).toHaveAttribute("href", "/");
    expect(getCurrentCrumb()).toHaveTextContent("Untitled");
    expect(screen.getByText("Draft")).toBeVisible();
    expect(screen.getByText("Saved")).toBeVisible();
    // Аватар в верхней панели и в подвале сайдбара — оба текущего пользователя.
    expect(screen.getAllByText("GH")).toHaveLength(2);
    expect(screen.queryByText(/^Shared with/)).toBeNull();

    for (const name of ["Share", "More options"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
  });

  it("сайдбар: черновик сверху активен, Weekly plan — ссылка, New document ведёт сюда же", async () => {
    await renderNewDocument();

    const links = getRecentLinks();

    expect(links.map((link) => link.textContent)).toEqual([
      "UntitledJust now · draft",
      "Weekly plan2 min ago",
      "Interview questionsYesterday",
      "Reading listTuesday",
      "Trip checklist12 Sep",
    ]);

    const [draft, weeklyPlan, ...inactive] = links;

    // Черновик без ?draft= ссылается на свой же адрес.
    expect(draft).toHaveAttribute("href", "/documents/new");
    expect(draft).toHaveAttribute("aria-current", "page");
    expect(weeklyPlan).toHaveAttribute("href", "/documents/weekly-plan");
    expect(weeklyPlan).not.toHaveAttribute("aria-current");
    expect(weeklyPlan).not.toHaveAttribute("aria-disabled");
    for (const link of inactive) {
      expect(link).toHaveAttribute("aria-disabled", "true");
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

    for (const tool of getToolbarTools()) {
      expect(tool).not.toHaveAttribute("aria-disabled");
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
      for (const tool of getToolbarTools()) {
        expect(tool).not.toHaveAttribute("aria-disabled");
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
