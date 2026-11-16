import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type Editor, type JSONContent } from "@tiptap/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentSaveProvider } from "../document-save-provider/document-save-provider";
import { DocumentWorkspace } from "../document-workspace/document-workspace";
import { DraftDocumentProvider } from "../draft-document-provider/draft-document-provider";
import { NewDocumentWorkspace } from "../new-document-workspace/new-document-workspace";

// jsdom не считает геометрию: у Range нет getClientRects, у document нет
// elementFromPoint, а ProseMirror зовёт их, когда прокручивает к курсору после
// команды с focus(). Нули вместо размеров ничего в проверках не меняют.
beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;

  // Меню прячется, когда «/» вне видимой части колонки (hideWhenDetached).
  // В jsdom у всего нулевые размеры, и «/» всегда вне её: здесь у каждого
  // элемента один и тот же прямоугольник, а у окна — ненулевой размер.
  Element.prototype.getBoundingClientRect = (): DOMRect =>
    new DOMRect(10, 10, 100, 20);
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: 1024,
  });
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    value: 768,
  });
});

// Сохранение здесь не проверяется: действия, которые ходят в backend,
// подменены (их импортирует DocumentSaveProvider нового документа).
// DocumentSaveProvider берёт роутер (router.refresh при смене роли).
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));

vi.mock("~/packages/documents/documents", () => ({
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

// Заголовок-название, абзац с текстом, пустая строка и пункт чек-листа.
const USER = { id: "user-id", name: "Ada Lovelace" };

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Plan" }],
    },
    { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
    { type: "paragraph" },
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: false },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Task" }] },
          ],
        },
      ],
    },
  ],
} satisfies JSONContent;

const ALL_ITEMS = [
  "Text",
  "Heading 1",
  "Heading 2",
  "Heading 3",
  "Bulleted list",
  "Numbered list",
  "Checklist",
  "Quote",
  "Code block",
  "Table",
  "Image",
  "File",
  "Divider",
  "Info callout",
  "Warning callout",
];

type EditorElement = HTMLElement & { editor: Editor };

const renderWorkspace = async (
  isEditable = true,
): Promise<{ editor: Editor; textbox: HTMLElement }> => {
  render(
    <DocumentWorkspace
      title="Plan"
      editedLabel="Edited 2 minutes ago"
      createdLabel="Created 14 Sep"
      content={CONTENT}
      isEditable={isEditable}
    />,
  );

  // Редактор создаётся после маунта (immediatelyRender: false). Tiptap
  // кладёт экземпляр на корень поля.
  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  return { editor: (textbox as EditorElement).editor, textbox };
};

// Позиция внутри блока верхнего уровня с номером index: начало его текста,
// или конец — если atEnd.
const getBlockPosition = (
  editor: Editor,
  index: number,
  atEnd = false,
): number => {
  let position = 0;

  for (let current = 0; current < index; current += 1) {
    position += editor.state.doc.child(current).nodeSize;
  }

  const block = editor.state.doc.child(index);
  // Внутрь блока; у списка — ещё на два уровня глубже (пункт и его абзац).
  const depth = block.isTextblock ? 1 : 3;

  return atEnd ? position + depth + block.textContent.length : position + depth;
};

// jsdom не вводит текст в contenteditable: курсор ставится и текст
// вставляется командами редактора, как это делает ввод с клавиатуры.
const typeAt = (editor: Editor, position: number, text: string): void => {
  act(() => {
    editor.chain().setTextSelection(position).insertContent(text).run();
  });
};

const type = (editor: Editor, text: string): void => {
  act(() => {
    editor.commands.insertContent(text);
  });
};

const EMPTY_LINE = 2;
const TASK_LIST = 3;

const openMenu = async (editor: Editor, query = ""): Promise<HTMLElement> => {
  typeAt(editor, getBlockPosition(editor, EMPTY_LINE), `/${query}`);

  return screen.findByRole("listbox", { name: "Insert block" });
};

const getOptionLabels = (listbox: HTMLElement): (string | null)[] => {
  return within(listbox)
    .queryAllByRole("option")
    .map((option) => option.textContent);
};

// Меню не открывается асинхронно: items() Suggestion ждёт микрозадачу.
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

const getSelectedLabel = (listbox: HTMLElement): string | null => {
  const selected = within(listbox)
    .getAllByRole("option")
    .filter((option) => option.getAttribute("aria-selected") === "true");

  expect(selected).toHaveLength(1);

  return selected[0]?.textContent ?? null;
};

const expectNoComboboxAttributes = (textbox: HTMLElement): void => {
  expect(textbox).not.toHaveAttribute("aria-controls");
  expect(textbox).not.toHaveAttribute("aria-activedescendant");
  expect(textbox).not.toHaveAttribute("aria-autocomplete");
  expect(textbox).toHaveAttribute("role", "textbox");
};

describe("Меню «/»", () => {
  it("«/» в пустой строке открывает меню со всеми пунктами; поле остаётся textbox", async () => {
    const { editor, textbox } = await renderWorkspace();

    expectNoComboboxAttributes(textbox);

    const listbox = await openMenu(editor);

    expect(getOptionLabels(listbox)).toEqual(ALL_ITEMS);
    expect(getSelectedLabel(listbox)).toBe("Text");
    expect(textbox).toHaveAttribute("role", "textbox");
    expect(textbox).toHaveAttribute("aria-controls", listbox.id);
    expect(textbox).toHaveAttribute("aria-autocomplete", "list");
    expect(textbox).toHaveAttribute(
      "aria-activedescendant",
      within(listbox).getByRole("option", { name: "Text" }).id,
    );
    // Фокус не уходит из текста.
    expect(listbox).not.toContainElement(
      document.activeElement as HTMLElement | null,
    );
    expect(screen.getByText("15 results")).toHaveAttribute(
      "aria-live",
      "polite",
    );
  });

  it("ввод фильтрует: /hea — три заголовка, /h2 — синоним, /zzz — No results", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "hea");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([
        "Heading 1",
        "Heading 2",
        "Heading 3",
      ]);
    });
    expect(screen.getByText("3 results")).toBeInTheDocument();

    act(() => {
      editor.commands.deleteRange({
        from: editor.state.selection.from - 3,
        to: editor.state.selection.from,
      });
    });
    type(editor, "h2");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual(["Heading 2"]);
    });
    expect(screen.getByText("1 result")).toBeInTheDocument();

    type(editor, "zzz");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([]);
    });
    expect(
      within(listbox.parentElement as HTMLElement).getByText("No results"),
    );
    expect(textbox).not.toHaveAttribute("aria-activedescendant");
    expect(textbox).toHaveAttribute("aria-controls", listbox.id);
  });

  it("стрелки двигают выбор по кругу, Enter превращает строку в Heading 2 и удаляет /запрос", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor);

    fireEvent.keyDown(textbox, { key: "ArrowUp" });

    await waitFor(() => {
      expect(getSelectedLabel(listbox)).toBe("Warning callout");
    });

    fireEvent.keyDown(textbox, { key: "ArrowDown" });

    await waitFor(() => {
      expect(getSelectedLabel(listbox)).toBe("Text");
    });

    fireEvent.keyDown(textbox, { key: "ArrowDown" });
    fireEvent.keyDown(textbox, { key: "ArrowDown" });

    await waitFor(() => {
      expect(getSelectedLabel(listbox)).toBe("Heading 2");
    });
    expect(textbox).toHaveAttribute(
      "aria-activedescendant",
      within(listbox).getByRole("option", { name: "Heading 2" }).id,
    );

    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("heading");
    expect(editor.state.doc.child(EMPTY_LINE).attrs["level"]).toBe(2);
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("");
    expect(editor.getText()).not.toContain("/");
    expectNoComboboxAttributes(textbox);
  });

  it.each([
    ["bul", "bulletList"],
    ["num", "orderedList"],
    ["todo", "taskList"],
    ["quo", "blockquote"],
  ])("/%s и Enter: строка становится %s", async (query, nodeName) => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, query);

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toHaveLength(1);
    });
    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe(nodeName);
    });
    expect(editor.getText()).not.toContain(`/${query}`);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("/div и Enter: на месте строки разделитель, строка под ним остаётся", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "div");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual(["Divider"]);
    });
    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe(
        "horizontalRule",
      );
    });
    expect(editor.state.doc.child(EMPTY_LINE + 1).type.name).toBe("taskList");
    expect(editor.getText()).not.toContain("/div");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it.each([
    ["callout", ["Info callout", "Warning callout"], "info"],
    ["warn", ["Warning callout"], "warning"],
  ])(
    "/%s и Enter: строка становится callout варианта %s",
    async (query, labels, variant) => {
      const { editor, textbox } = await renderWorkspace();
      const listbox = await openMenu(editor, query);

      await waitFor(() => {
        expect(getOptionLabels(listbox)).toEqual(labels);
      });
      fireEvent.keyDown(textbox, { key: "Enter" });

      await waitFor(() => {
        expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("callout");
      });
      expect(editor.state.doc.child(EMPTY_LINE).attrs["variant"]).toBe(variant);
      expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("");
      // Курсор — в пустом абзаце внутри callout.
      expect(editor.state.selection.$from.node(1).type.name).toBe("callout");
    },
  );

  it("/code и Enter: строка становится пустым блоком кода plaintext, курсор в нём", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "code");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual(["Code block"]);
    });
    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("codeBlock");
    });
    expect(editor.state.doc.child(EMPTY_LINE).attrs["language"]).toBe(
      "plaintext",
    );
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("");
    expect(editor.state.selection.$from.parent.type.name).toBe("codeBlock");
  });

  // Ветка codeBlock в isSlashMenuAllowed (slash-menu.extension.ts): в
  // блоке кода «/» — символ кода, в начале строки и после пробела тоже.
  it("«/» внутри блока кода меню не открывает и остаётся текстом кода", async () => {
    const { editor } = await renderWorkspace();

    act(() => {
      editor
        .chain()
        .setTextSelection(getBlockPosition(editor, EMPTY_LINE))
        .setCodeBlock({ language: "typescript" })
        .run();
    });
    typeAt(editor, getBlockPosition(editor, EMPTY_LINE), "/");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();

    type(editor, "/ comment /");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("codeBlock");
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("// comment /");
  });

  it("клик мышью по пункту выбирает его", async () => {
    const { editor } = await renderWorkspace();
    const listbox = await openMenu(editor);
    const option = within(listbox).getByRole("option", { name: "Quote" });

    fireEvent.mouseDown(option);
    fireEvent.click(option);

    await waitFor(() => {
      expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("blockquote");
    });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("Escape закрывает меню, /запрос остаётся текстом, атрибуты сняты", async () => {
    const { editor, textbox } = await renderWorkspace();

    await openMenu(editor, "hea");
    fireEvent.keyDown(textbox, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("paragraph");
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("/hea");
    expectNoComboboxAttributes(textbox);

    // Дальнейший ввод в том же /запросе меню снова не открывает.
    type(editor, "d");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("фильтр по началу слова: /ist ничего не находит", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "ist");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([]);
    });
    expect(
      within(listbox.parentElement as HTMLElement).getByText("No results"),
    ).toBeVisible();
    expect(textbox).not.toHaveAttribute("aria-activedescendant");
  });

  it("каждый новый запрос делает активным первый пункт", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "h");

    fireEvent.keyDown(textbox, { key: "ArrowDown" });

    await waitFor(() => {
      expect(getSelectedLabel(listbox)).toBe("Heading 2");
    });

    type(editor, "e");

    await waitFor(() => {
      expect(getSelectedLabel(listbox)).toBe("Heading 1");
    });
  });

  it("стрелки при «No results» не перехватываются: курсор может уйти со строки", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "zzz");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([]);
    });

    // fireEvent возвращает false, если обработчик вызвал preventDefault:
    // ProseMirror делает это, когда плагин забрал клавишу себе.
    expect(fireEvent.keyDown(textbox, { key: "ArrowDown" })).toBe(true);
    expect(fireEvent.keyDown(textbox, { key: "ArrowUp" })).toBe(true);

    // С пунктами стрелки остаются за меню.
    act(() => {
      editor.commands.deleteRange({
        from: editor.state.selection.from - 3,
        to: editor.state.selection.from,
      });
    });

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual(ALL_ITEMS);
    });
    expect(fireEvent.keyDown(textbox, { key: "ArrowDown" })).toBe(false);
  });

  it("нажатие в любом месте списка не забирает фокус из текста, клик по пункту выбирает", async () => {
    const { editor } = await renderWorkspace();
    const listbox = await openMenu(editor);
    const content = listbox.parentElement as HTMLElement;
    const option = within(listbox).getByRole("option", { name: "Quote" });

    // Поле списка, сам listbox и пункт: у всех mousedown отменён.
    expect(fireEvent.mouseDown(content)).toBe(false);
    expect(fireEvent.mouseDown(listbox)).toBe(false);
    expect(fireEvent.mouseDown(option)).toBe(false);

    fireEvent.click(option);

    await waitFor(() => {
      expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("blockquote");
    });
  });

  it("нажатие на «No results» тоже не забирает фокус", async () => {
    const { editor } = await renderWorkspace();
    const listbox = await openMenu(editor, "zzz");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([]);
    });
    expect(
      fireEvent.mouseDown(
        within(listbox.parentElement as HTMLElement).getByText("No results"),
      ),
    ).toBe(false);
  });

  it("активный пункт прокручивается в видимую часть: при стрелках и при смене списка", async () => {
    const scrollIntoView = vi.fn();

    Element.prototype.scrollIntoView = scrollIntoView;

    try {
      const { editor, textbox } = await renderWorkspace();
      const listbox = await openMenu(editor);
      const getOption = (name: string): HTMLElement =>
        within(listbox).getByRole("option", { name });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts.at(-1)).toBe(getOption("Text"));
      });
      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "nearest" });

      fireEvent.keyDown(textbox, { key: "ArrowDown" });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts.at(-1)).toBe(
          getOption("Heading 1"),
        );
      });

      fireEvent.keyDown(textbox, { key: "ArrowUp" });

      await waitFor(() => {
        expect(scrollIntoView.mock.contexts.at(-1)).toBe(getOption("Text"));
      });

      // /t: активным остаётся Text — тот же id, но список другой, и пункт
      // снова прокручивается в видимую часть.
      const calls = scrollIntoView.mock.calls.length;

      type(editor, "t");

      await waitFor(() => {
        expect(getOptionLabels(listbox)).not.toEqual(ALL_ITEMS);
      });
      await waitFor(() => {
        expect(scrollIntoView.mock.calls.length).toBeGreaterThan(calls);
      });
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(getOption("Text"));
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("атрибуты ARIA снимаются с поля, когда меню размонтируется", async () => {
    const properties = {
      title: "Plan",
      editedLabel: "Edited 2 minutes ago",
      createdLabel: "Created 14 Sep",
      content: CONTENT,
    };
    const { rerender } = render(<DocumentWorkspace {...properties} />);
    const textbox = await screen.findByRole("textbox", {
      name: "Document text",
    });
    const { editor } = textbox as EditorElement;

    await openMenu(editor);
    expect(textbox).toHaveAttribute("aria-controls");

    // Без права на правку SlashMenu не рисуется, а редактор остаётся.
    rerender(<DocumentWorkspace {...properties} isEditable={false} />);

    await waitFor(() => {
      expect(textbox).not.toHaveAttribute("aria-controls");
    });
    expect(textbox).not.toHaveAttribute("aria-activedescendant");
    expect(textbox).not.toHaveAttribute("aria-autocomplete");
  });

  it("фокус, вернувшийся в текст, меню не закрывает; фокус на toolbar закрывает", async () => {
    const { editor, textbox } = await renderWorkspace();

    await openMenu(editor, "hea");
    fireEvent.focusIn(textbox);
    await flush();

    expect(
      screen.getByRole("listbox", { name: "Insert block" }),
    ).toBeInTheDocument();

    fireEvent.focusIn(
      within(screen.getByRole("toolbar", { name: "Formatting" })).getByRole(
        "button",
        { name: "Bold" },
      ),
    );

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("/hea");
    expectNoComboboxAttributes(textbox);
  });

  it("«/» в середине слова и в строке-названии меню не открывает", async () => {
    const { editor } = await renderWorkspace();

    typeAt(editor, getBlockPosition(editor, EMPTY_LINE), "a/b");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();

    typeAt(editor, getBlockPosition(editor, 0, true), " /");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();

    typeAt(editor, getBlockPosition(editor, 0), "/");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(editor.state.doc.child(0).textContent).toBe("/Plan /");
  });

  it("после пробела в тексте меню открывается", async () => {
    const { editor } = await renderWorkspace();

    typeAt(editor, getBlockPosition(editor, 1, true), " /");

    expect(
      await screen.findByRole("listbox", { name: "Insert block" }),
    ).toBeInTheDocument();
  });

  it("пункты, которые нельзя применить здесь, не показываются (заголовок в пункте чек-листа)", async () => {
    const { editor } = await renderWorkspace();

    typeAt(editor, getBlockPosition(editor, TASK_LIST), "/");

    const listbox = await screen.findByRole("listbox", {
      name: "Insert block",
    });

    await waitFor(() => {
      expect(getOptionLabels(listbox)).not.toContain("Heading 1");
    });
    expect(getOptionLabels(listbox)).toContain("Text");
    // В пункте чек-листа — только абзацы: callout туда не обернуть, а
    // разделитель разделил бы список (isDividerAllowed).
    expect(getOptionLabels(listbox)).not.toContain("Divider");
    expect(getOptionLabels(listbox)).not.toContain("Info callout");
    expect(getOptionLabels(listbox)).not.toContain("Warning callout");
    // Блок кода — тоже не абзац, таблица тоже (isTableAllowed).
    expect(getOptionLabels(listbox)).not.toContain("Code block");
    expect(getOptionLabels(listbox)).not.toContain("Table");
  });

  // Enter пункта чек-листа (разбить пункт) не должен опередить меню.
  it("Enter в пункте чек-листа выбирает пункт меню, а не разбивает пункт", async () => {
    const { editor, textbox } = await renderWorkspace();

    typeAt(editor, getBlockPosition(editor, TASK_LIST), "/");

    const listbox = await screen.findByRole("listbox", {
      name: "Insert block",
    });

    expect(getSelectedLabel(listbox)).toBe("Text");

    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(TASK_LIST).type.name).toBe("paragraph");
    expect(editor.state.doc.child(TASK_LIST).textContent).toBe("Task");
    // Пункт не разбит: второго пункта (и самого списка) нет.
    expect(editor.getHTML()).not.toContain("<li");
  });

  it("Enter при «No results» разбивает строку как обычно и закрывает меню", async () => {
    const { editor, textbox } = await renderWorkspace();
    const listbox = await openMenu(editor, "zzz");

    await waitFor(() => {
      expect(getOptionLabels(listbox)).toEqual([]);
    });
    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(EMPTY_LINE).textContent).toBe("/zzz");
    expect(editor.state.doc.child(EMPTY_LINE + 1).type.name).toBe("paragraph");
    expect(editor.state.doc.child(EMPTY_LINE + 1).textContent).toBe("");
  });

  it("новый документ: «/» под названием прячет шаблоны, пустой Heading 2 возвращает их", async () => {
    render(
      <DraftDocumentProvider>
        <DocumentSaveProvider document={null} access="owner" user={USER}>
          <NewDocumentWorkspace />
        </DocumentSaveProvider>
      </DraftDocumentProvider>,
    );

    const textbox = await screen.findByRole("textbox", {
      name: "Document text",
    });
    const { editor } = textbox as EditorElement;

    expect(screen.getByRole("button", { name: "Weekly plan" })).toBeVisible();

    typeAt(editor, getBlockPosition(editor, 1), "/hea");

    await screen.findByRole("listbox", { name: "Insert block" });
    expect(screen.queryByRole("button", { name: "Weekly plan" })).toBeNull();

    fireEvent.keyDown(textbox, { key: "ArrowDown" });
    fireEvent.keyDown(textbox, { key: "Enter" });

    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(editor.state.doc.child(1).type.name).toBe("heading");
    expect(editor.state.doc.child(1).attrs["level"]).toBe(2);
    expect(screen.getByRole("button", { name: "Weekly plan" })).toBeVisible();
  });

  it("viewer: расширения меню нет, «/» ничего не открывает", async () => {
    const { editor } = await renderWorkspace(false);

    expect(
      editor.extensionManager.extensions.map(({ name }) => name),
    ).not.toContain("slashMenu");

    typeAt(editor, getBlockPosition(editor, EMPTY_LINE), "/");
    await flush();

    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("Меню «Insert»", () => {
  const getInsertButton = (): HTMLElement => {
    return within(
      screen.getByRole("toolbar", { name: "Formatting" }),
    ).getByRole("button", { name: "Insert" });
  };

  it("пункт вставляет блок под курсором, курсор возвращается в текст", async () => {
    const { editor, textbox } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(getBlockPosition(editor, EMPTY_LINE));
    });

    const trigger = getInsertButton();

    expect(trigger).not.toHaveAttribute("aria-disabled");

    act(() => {
      trigger.focus();
    });
    fireEvent.keyDown(trigger, { key: "Enter" });

    const menu = await screen.findByRole("menu");

    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(ALL_ITEMS);

    // Отложенный на кадр focus() команды отключён: курсор в текст должен
    // вернуть обработчик закрытия меню, как у BlockTypeMenu.
    const frames = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 0);

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Heading 2" }));

    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
    });
    expect(editor.state.doc.child(EMPTY_LINE).type.name).toBe("heading");
    expect(editor.state.doc.child(EMPTY_LINE).attrs["level"]).toBe(2);
    await waitFor(() => {
      expect(textbox).toHaveFocus();
    });
    frames.mockRestore();
  });

  it("в строке-названии кнопка неактивна и объясняет почему, как «/» там не открывается", async () => {
    const { editor } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(getBlockPosition(editor, 0, true));
    });

    await waitFor(() => {
      expect(getInsertButton()).toHaveAttribute("aria-disabled", "true");
    });
    expect(getInsertButton()).toHaveAccessibleDescription(
      "Blocks can't be inserted into the title",
    );

    act(() => {
      getInsertButton().focus();
    });
    fireEvent.keyDown(getInsertButton(), { key: "Enter" });
    await flush();

    expect(screen.queryByRole("menu")).toBeNull();
    expect(editor.state.doc.child(0).type.name).toBe("heading");

    act(() => {
      editor.commands.setTextSelection(getBlockPosition(editor, EMPTY_LINE));
    });

    await waitFor(() => {
      expect(getInsertButton()).not.toHaveAttribute("aria-disabled");
    });
    expect(getInsertButton()).not.toHaveAttribute("title");
  });

  it("у пустого нового документа кнопка неактивна и меню не открывает", async () => {
    render(
      <DraftDocumentProvider>
        <DocumentSaveProvider document={null} access="owner" user={USER}>
          <NewDocumentWorkspace />
        </DocumentSaveProvider>
      </DraftDocumentProvider>,
    );

    await screen.findByRole("textbox", { name: "Document text" });

    const trigger = getInsertButton();

    expect(trigger).toHaveAttribute("aria-disabled", "true");

    act(() => {
      trigger.focus();
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    await flush();

    expect(screen.queryByRole("menu")).toBeNull();
  });
});
