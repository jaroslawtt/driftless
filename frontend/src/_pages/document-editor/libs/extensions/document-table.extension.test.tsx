import { documentContentValidationSchema } from "@shared/index";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { columnResizingPluginKey } from "@tiptap/pm/tables";
import { Editor, type JSONContent } from "@tiptap/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentWorkspace } from "../components/document-workspace/document-workspace";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { DOCUMENT_INSERT_ITEMS } from "../constants/constants";
import {
  canInsertItem,
  canResizeColumn,
  hasColumnWidths,
  resetColumnWidths,
  resizeColumn,
  runInsertItem,
} from "../helpers/helpers";
import { getDocumentExtensions } from "./get-document-extensions";

// Таблицы в редакторе (ADR-0009, решения 7 и 9): клавиши Tab, меню «Table»
// в toolbar, пункт «Table» в меню «/» и «Insert», статичный рендер до
// маунта и режим чтения.

beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;

  // Меню «/» прячется, когда «/» вне видимой части колонки: здесь у
  // каждого элемента один прямоугольник, у окна — ненулевой размер.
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

vi.mock("~/packages/documents/documents", () => ({
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

const cell = (
  value: string,
  type: "tableCell" | "tableHeader" = "tableCell",
  colwidth: null | number[] = null,
): JSONContent => {
  return {
    type,
    attrs: { colspan: 1, rowspan: 1, colwidth },
    content: [{ type: "paragraph", content: [text(value)] }],
  };
};

const row = (...cells: JSONContent[]): JSONContent => {
  return { type: "tableRow", content: cells };
};

// Строка заголовков с шириной первого столбца и одна строка ячеек.
const TABLE = {
  type: "table",
  content: [
    row(cell("Name", "tableHeader", [150]), cell("Role", "tableHeader")),
    row(cell("Ada", "tableCell", [150]), cell("Engineer")),
  ],
} satisfies JSONContent;

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [text("Team")],
    },
    { type: "paragraph", content: [text("Intro")] },
    TABLE,
    { type: "paragraph" },
  ],
} satisfies JSONContent;

let editor: Editor | null = null;

const createEditor = (content: JSONContent | string = CONTENT): Editor => {
  editor = new Editor({ extensions: getDocumentExtensions(""), content });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
  vi.restoreAllMocks();
});

// Нажатие клавиши так, как его получает ProseMirror.
const press = (current: Editor, key: string, shiftKey = false): boolean => {
  return (
    current.view.someProp("handleKeyDown", (handleKeyDown) => {
      return handleKeyDown(
        current.view,
        new KeyboardEvent("keydown", { key, shiftKey }),
      );
    }) ?? false
  );
};

// Позиция внутри текста ячейки с данным текстом.
const getCellTextPosition = (current: Editor, value: string): number => {
  let found = -1;

  current.state.doc.descendants((node, position) => {
    if (found === -1 && node.isText && node.text === value) {
      found = position;
    }

    return found === -1;
  });

  expect(found).toBeGreaterThan(-1);

  return found;
};

const getParentText = (current: Editor): string => {
  return current.state.selection.$from.parent.textContent;
};

const getTableJson = (current: Editor): JSONContent | undefined => {
  return current.getJSON().content?.find((block) => block.type === "table");
};

describe("таблица: клавиши", () => {
  it("Tab идёт в следующую ячейку, Shift+Tab — назад", () => {
    const current = createEditor();

    current.commands.setTextSelection(getCellTextPosition(current, "Name"));
    expect(press(current, "Tab")).toBe(true);
    expect(getParentText(current)).toBe("Role");

    expect(press(current, "Tab")).toBe(true);
    expect(getParentText(current)).toBe("Ada");

    expect(press(current, "Tab", true)).toBe(true);
    expect(getParentText(current)).toBe("Role");
  });

  it("Tab в последней ячейке добавляет строку, курсор в её первой ячейке", () => {
    const current = createEditor();

    current.commands.setTextSelection(getCellTextPosition(current, "Engineer"));
    expect(press(current, "Tab")).toBe(true);

    const table = getTableJson(current);

    expect(table?.content).toHaveLength(3);
    expect(current.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(current.state.selection.$from.node(-1).type.name).toBe("tableCell");
    expect(getParentText(current)).toBe("");
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  // Tab пункта списка (sinkListItem) не должен опередить таблицу: иначе
  // таблица во втором пункте списка уезжала бы на уровень глубже.
  it("Tab в таблице внутри пункта списка идёт по ячейкам, а не вкладывает пункт", () => {
    const current = createEditor({
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [text("First")] }],
            },
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [text("Second")] },
                TABLE,
              ],
            },
          ],
        },
      ],
    });

    current.commands.setTextSelection(getCellTextPosition(current, "Name"));
    expect(press(current, "Tab")).toBe(true);
    expect(getParentText(current)).toBe("Role");
    expect(current.getJSON().content?.[0]?.content).toHaveLength(2);
  });
});

describe("таблица: разделитель в ячейке", () => {
  // Ввод с клавиатуры так, как его получает ProseMirror: правила ввода
  // смотрят каждый символ.
  const typeText = (current: Editor, value: string): void => {
    for (const character of value) {
      const { from, to } = current.state.selection;
      const handled = current.view.someProp("handleTextInput", (handler) => {
        return handler(current.view, from, to, character, () => {
          return current.state.tr.insertText(character, from, to);
        });
      });

      if (handled !== true) {
        current.view.dispatch(current.state.tr.insertText(character, from, to));
      }
    }
  };

  it("«---» в пустой ячейке остаётся текстом, таблица не режется; пункт Divider там не применяется", () => {
    const current = createEditor({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            row(cell("A"), {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [{ type: "paragraph" }],
            }),
          ],
        },
      ],
    });
    const DIVIDER = DOCUMENT_INSERT_ITEMS.find(
      (item) => item.id === "horizontal-rule",
    );

    // Пустой абзац второй ячейки: после текста «A» — конец абзаца, ячейки
    // и начало следующей ячейки с её абзацем.
    current.commands.setTextSelection(getCellTextPosition(current, "A") + 5);
    expect(current.state.selection.$from.parent.childCount).toBe(0);
    expect(DIVIDER !== undefined && canInsertItem(current, DIVIDER)).toBe(
      false,
    );

    // StarterKit's TrailingNode keeps a line after the table.
    const blocks = current.getJSON().content?.map((block) => block.type);

    expect(blocks).toEqual(["table", "paragraph"]);

    typeText(current, "---");

    expect(current.getJSON().content?.map((block) => block.type)).toEqual(
      blocks,
    );
    expect(getParentText(current)).toBe("---");
  });
});

describe("таблица: пункт «Table» меню вставки", () => {
  const TABLE_ITEM = DOCUMENT_INSERT_ITEMS.find((item) => item.id === "table");

  it("вставляет таблицу 3×3 со строкой заголовков, курсор в первой ячейке", () => {
    const current = createEditor();

    expect(TABLE_ITEM).toBeDefined();

    if (TABLE_ITEM === undefined) {
      return;
    }

    current.commands.setTextSelection(current.state.doc.content.size - 1);
    expect(canInsertItem(current, TABLE_ITEM)).toBe(true);
    runInsertItem(current, TABLE_ITEM);

    const tables = (current.getJSON().content ?? []).filter(
      (block) => block.type === "table",
    );
    const inserted: JSONContent | undefined = tables[1];

    expect(tables).toHaveLength(2);
    expect(inserted?.content).toHaveLength(3);
    expect(
      inserted?.content?.map((tableRow) =>
        tableRow.content?.map((tableCell) => tableCell.type),
      ),
    ).toEqual([
      ["tableHeader", "tableHeader", "tableHeader"],
      ["tableCell", "tableCell", "tableCell"],
      ["tableCell", "tableCell", "tableCell"],
    ]);
    expect(current.state.selection.$from.node(-1).type.name).toBe(
      "tableHeader",
    );
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  it("в ячейке, в callout и в пункте чек-листа не применяется", () => {
    if (TABLE_ITEM === undefined) {
      throw new Error("No Table item");
    }

    const inCell = createEditor();

    inCell.commands.setTextSelection(getCellTextPosition(inCell, "Ada"));
    expect(canInsertItem(inCell, TABLE_ITEM)).toBe(false);

    const before = inCell.getJSON();

    runInsertItem(inCell, TABLE_ITEM);
    expect(inCell.getJSON()).toEqual(before);
    inCell.destroy();

    const inBlocks = createEditor({
      type: "doc",
      content: [
        {
          type: "callout",
          attrs: { variant: "info" },
          content: [{ type: "paragraph", content: [text("Note")] }],
        },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [{ type: "paragraph", content: [text("Task")] }],
            },
          ],
        },
      ],
    });

    inBlocks.commands.setTextSelection(getCellTextPosition(inBlocks, "Note"));
    expect(canInsertItem(inBlocks, TABLE_ITEM)).toBe(false);
    inBlocks.commands.setTextSelection(getCellTextPosition(inBlocks, "Task"));
    expect(canInsertItem(inBlocks, TABLE_ITEM)).toBe(false);
  });
});

type EditorElement = HTMLElement & { editor: Editor };

const renderWorkspace = async (
  isEditable = true,
): Promise<{ editor: Editor; textbox: HTMLElement }> => {
  render(
    <DocumentWorkspace
      title="Team"
      editedLabel=""
      createdLabel="Created 14 Sep"
      content={CONTENT}
      isEditable={isEditable}
    />,
  );

  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  return { editor: (textbox as EditorElement).editor, textbox };
};

const getTableButton = (): HTMLElement => {
  return within(screen.getByRole("toolbar", { name: "Formatting" })).getByRole(
    "button",
    { name: "Table options" },
  );
};

const openTableMenu = async (): Promise<HTMLElement> => {
  const trigger = getTableButton();

  act(() => {
    trigger.focus();
  });
  fireEvent.keyDown(trigger, { key: "Enter" });

  return screen.findByRole("menu");
};

// Пункты меню и пункт-флажок «Header row».
const getMenuItems = (menu: HTMLElement): HTMLElement[] => {
  return Array.from(
    menu.querySelectorAll<HTMLElement>(
      "[role='menuitem'], [role='menuitemcheckbox']",
    ),
  );
};

const choose = async (menu: HTMLElement, name: string): Promise<void> => {
  const item = getMenuItems(menu).find((menuItem) => {
    return menuItem.textContent === name;
  });

  expect(item).toBeDefined();
  fireEvent.click(item ?? menu);

  await waitFor(() => {
    expect(screen.queryByRole("menu")).toBeNull();
  });
};

const getShape = (current: Editor): string[][] => {
  return (getTableJson(current)?.content ?? []).map((tableRow) =>
    (tableRow.content ?? []).map((tableCell) => {
      const marker = tableCell.type === "tableHeader" ? "th" : "td";

      return `${marker}:${tableCell.content?.[0]?.content?.[0]?.text ?? ""}`;
    }),
  );
};

describe("таблица: меню «Table» в toolbar", () => {
  it("вне таблицы кнопка aria-disabled, меню не открывается и объясняет почему", async () => {
    const { editor: current } = await renderWorkspace();

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Intro"));
    });

    const trigger = getTableButton();

    await waitFor(() => {
      expect(trigger).toHaveAttribute("aria-disabled", "true");
    });
    expect(trigger).toHaveAttribute(
      "title",
      "Place the caret in a table to change it",
    );

    act(() => {
      trigger.focus();
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("в таблице: строки и столбцы добавляются и удаляются, курсор возвращается в текст", async () => {
    const { editor: current, textbox } = await renderWorkspace();

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
    });

    await waitFor(() => {
      expect(getTableButton()).not.toHaveAttribute("aria-disabled");
    });

    let menu = await openTableMenu();

    expect(getMenuItems(menu).map((item) => item.textContent)).toEqual([
      "Insert row above",
      "Insert row below",
      "Insert column left",
      "Insert column right",
      "Delete row",
      "Delete column",
      "Wider column",
      "Narrower column",
      "Reset column widths",
      "Header row",
      "Delete table",
    ]);

    await choose(menu, "Insert row below");
    expect(getShape(current)).toEqual([
      ["th:Name", "th:Role"],
      ["td:Ada", "td:Engineer"],
      ["td:", "td:"],
    ]);
    await waitFor(() => {
      expect(textbox).toHaveFocus();
    });

    menu = await openTableMenu();
    await choose(menu, "Insert row above");
    menu = await openTableMenu();
    await choose(menu, "Insert column right");
    menu = await openTableMenu();
    await choose(menu, "Insert column left");
    // Курсор остаётся в ячейке «Ada»: столбцы встают справа и слева от неё.
    expect(getShape(current)).toEqual([
      ["th:", "th:Name", "th:", "th:Role"],
      ["td:", "td:", "td:", "td:"],
      ["td:", "td:Ada", "td:", "td:Engineer"],
      ["td:", "td:", "td:", "td:"],
    ]);

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
    });
    menu = await openTableMenu();
    await choose(menu, "Delete row");
    menu = await openTableMenu();
    await choose(menu, "Delete column");
    // После удаления строки курсор в первой ячейке строки под ней: удалён
    // первый столбец.
    expect(getShape(current)).toEqual([
      ["th:Name", "th:", "th:Role"],
      ["td:", "td:", "td:"],
      ["td:", "td:", "td:"],
    ]);
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  it("«Header row» — пункт-флажок: снимает и возвращает строку заголовков", async () => {
    const { editor: current } = await renderWorkspace();

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
    });

    let menu = await openTableMenu();
    const headerRow = within(menu).getByRole("menuitemcheckbox", {
      name: "Header row",
    });

    expect(headerRow).toHaveAttribute("aria-checked", "true");
    await choose(menu, "Header row");
    expect(getShape(current)[0]).toEqual(["td:Name", "td:Role"]);

    menu = await openTableMenu();
    expect(
      within(menu).getByRole("menuitemcheckbox", { name: "Header row" }),
    ).toHaveAttribute("aria-checked", "false");
    await choose(menu, "Header row");
    expect(getShape(current)[0]).toEqual(["th:Name", "th:Role"]);
  });

  it("в таблице из одной строки и одного столбца «Delete row» и «Delete column» недоступны; «Delete table» удаляет таблицу", async () => {
    const { editor: current } = await renderWorkspace();

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
      current.commands.deleteRow();
      current.commands.setTextSelection(getCellTextPosition(current, "Name"));
      current.commands.deleteColumn();
      current.commands.setTextSelection(getCellTextPosition(current, "Role"));
    });
    expect(getShape(current)).toEqual([["th:Role"]]);

    const menu = await openTableMenu();

    expect(
      within(menu).getByRole("menuitem", { name: "Delete row" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      within(menu).getByRole("menuitem", { name: "Delete column" }),
    ).toHaveAttribute("aria-disabled", "true");

    await choose(menu, "Delete table");
    expect(getTableJson(current)).toBeUndefined();
    await waitFor(() => {
      expect(getTableButton()).toHaveAttribute("aria-disabled", "true");
    });
  });
});

describe("таблица: меню «/»", () => {
  it("«/» в ячейке: пункта «Table» нет; в обычной строке он есть и вставляет таблицу", async () => {
    const { editor: current } = await renderWorkspace();

    act(() => {
      current
        .chain()
        .setTextSelection(getCellTextPosition(current, "Ada"))
        .insertContent("/")
        .run();
    });

    let listbox = await screen.findByRole("listbox", { name: "Insert block" });
    const getLabels = (): (null | string)[] =>
      within(listbox)
        .queryAllByRole("option")
        .map((option) => option.textContent);

    await waitFor(() => {
      expect(getLabels()).toContain("Text");
    });
    // В ячейке только абзацы: остаётся один «Text». Разделитель разрезал
    // бы таблицу (isDividerAllowed), остальное ячейка не принимает.
    expect(getLabels()).toEqual(["Text"]);

    fireEvent.keyDown(current.view.dom, { key: "Escape" });
    act(() => {
      current
        .chain()
        .setTextSelection(current.state.doc.content.size - 1)
        .insertContent("/table")
        .run();
    });

    listbox = await screen.findByRole("listbox", { name: "Insert block" });
    await waitFor(() => {
      expect(getLabels()).toEqual(["Table"]);
    });
    fireEvent.keyDown(current.view.dom, { key: "Enter" });

    await waitFor(() => {
      expect(
        (current.getJSON().content ?? []).filter(
          (block) => block.type === "table",
        ),
      ).toHaveLength(2);
    });
    expect(current.getText()).not.toContain("/table");
  });
});

// React пишет style без пробелов и без «;» в конце, ProseMirror — с ними:
// одна и та же запись CSS.
const normalizeStyles = (html: string | undefined): string | undefined => {
  return html?.replaceAll(/style="([^"]*)"/g, (_match, value: string) => {
    return `style="${value.replaceAll(/\s+/g, "").replace(/;$/, "")}"`;
  });
};

// Ширины, которые видит браузер: стиль таблицы и каждого <col>.
const getTableGeometry = (
  root: ParentNode,
): { cols: string[]; table: string; wrappers: number } => {
  const table = root.querySelector<HTMLTableElement>(
    "div.tableWrapper > table",
  );

  return {
    wrappers: root.querySelectorAll("div.tableWrapper").length,
    table: `${table?.style.width ?? ""}|${table?.style.minWidth ?? ""}`,
    cols: Array.from(
      root.querySelectorAll<HTMLTableColElement>(
        "div.tableWrapper > table > colgroup > col",
      ),
      (col) => `${col.style.width}|${col.style.minWidth}`,
    ),
  };
};

describe("таблица: статичный рендер", () => {
  it("HTML до маунта совпадает с HTML редактора", () => {
    const extensions = getDocumentExtensions("");
    const current = createEditor();
    const container = document.createElement("div");

    container.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={CONTENT}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    const staticHtml = container.querySelector(".document-content")?.innerHTML;

    // getHTML() — сериализатор, без br.ProseMirror-trailingBreak, который
    // DOM редактора и статичный рендер ставят в пустую строку.
    expect(
      normalizeStyles(
        staticHtml?.replaceAll(/<br class=.ProseMirror-trailingBreak.>/g, ""),
      ),
    ).toBe(normalizeStyles(current.getHTML()));
    // name="value": строки с двойными кавычками внутри линтер и Prettier
    // переписывают друг другу по кругу.
    const quote = String.fromCodePoint(34);
    const wrapper = [
      `class=${quote}tableWrapper${quote}`,
      `tabindex=${quote}0${quote}`,
      `role=${quote}region${quote}`,
      `aria-label=${quote}Table${quote}`,
    ].join(" ");
    const tableStyle = `style=${quote}min-width:230px${quote}`;

    expect(staticHtml).toContain(
      `<div ${wrapper}><table ${tableStyle}><colgroup>`,
    );
  });

  it.each([
    ["редактор", true],
    ["viewer", false],
  ])(
    "обёртка, ширина таблицы и столбцов до маунта те же, что рисует %s",
    async (_name, isEditable) => {
      const container = document.createElement("div");

      container.innerHTML = renderToStaticMarkup(
        <StaticDocumentContent
          content={CONTENT}
          extensions={getDocumentExtensions("", { isEditable })}
          editedLabel=""
          hasPlaceholders={false}
        />,
      );

      const { textbox } = await renderWorkspace(isEditable);
      const live = getTableGeometry(textbox);

      expect(getTableGeometry(container)).toEqual(live);
      expect(live).toEqual({
        wrappers: 1,
        table: "|230px",
        cols: ["150px|", "|80px"],
      });
    },
  );
});

describe("таблица: режим чтения", () => {
  it("viewer: таблица только для чтения, без изменения ширины столбцов; у редактора оно есть", async () => {
    const { editor: viewerEditor, textbox } = await renderWorkspace(false);

    expect(viewerEditor.isEditable).toBe(false);
    expect(textbox).toHaveAttribute("contenteditable", "false");
    expect(textbox.querySelector("table")).not.toBeNull();
    expect(
      columnResizingPluginKey.getState(viewerEditor.state),
    ).toBeUndefined();
    expect(
      within(document.body).queryByRole("toolbar", { name: "Formatting" }),
    ).toBeNull();

    const writer = createEditor();

    expect(columnResizingPluginKey.getState(writer.state)).toBeDefined();
  });
});

describe("таблица: обёртка читателя и заголовки столбцов", () => {
  it("у viewer обёртка — фокусируемая область «Table», у редактора — нет; th с scope=col", async () => {
    const { textbox } = await renderWorkspace(false);
    const wrapper = textbox.querySelector("div.tableWrapper");

    expect(wrapper).toHaveAttribute("tabindex", "0");
    expect(wrapper).toHaveAttribute("role", "region");
    expect(wrapper).toHaveAttribute("aria-label", "Table");
    expect(
      Array.from(textbox.querySelectorAll("th"), (th) =>
        th.getAttribute("scope"),
      ),
    ).toEqual(["col", "col"]);

    const writer = createEditor();
    const writerWrapper = writer.view.dom.querySelector("div.tableWrapper");

    expect(writerWrapper).not.toBeNull();
    expect(writerWrapper).not.toHaveAttribute("tabindex");
    expect(writerWrapper).not.toHaveAttribute("role");
  });

  it("статичный рендер: та же область и scope=col до маунта, без предупреждений React", () => {
    const consoleError = vi.spyOn(console, "error");
    const container = document.createElement("div");

    container.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={CONTENT}
        extensions={getDocumentExtensions("")}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    expect(
      within(container).getByRole("region", { name: "Table" }),
    ).toHaveAttribute("tabindex", "0");
    expect(
      Array.from(container.querySelectorAll("th"), (th) =>
        th.getAttribute("scope"),
      ),
    ).toEqual(["col", "col"]);
    // «tabindex» вместо «tabIndex» React отверг бы с предупреждением.
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("таблица: Shift+Tab в первой ячейке", () => {
  const inListItem = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [text("First")] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [text("Second")] }, TABLE],
          },
        ],
      },
    ],
  } satisfies JSONContent;

  it("в таблице внутри пункта списка остаётся в ячейке и не поднимает пункт", () => {
    const current = createEditor(inListItem);

    current.commands.setTextSelection(getCellTextPosition(current, "Name"));

    // После первой транзакции: TrailingNode из StarterKit добавляет строку.
    const before = current.getJSON();

    expect(press(current, "Tab", true)).toBe(true);
    expect(current.getJSON()).toEqual(before);
    expect(getParentText(current)).toBe("Name");
  });

  it("в таблице вне списка не перехватывается: фокус уходит, как из текста", () => {
    const current = createEditor();
    const before = current.getJSON();

    current.commands.setTextSelection(getCellTextPosition(current, "Name"));
    expect(press(current, "Tab", true)).toBe(false);
    expect(current.getJSON()).toEqual(before);
  });
});

describe("таблица: строка без ячеек под rowspan", () => {
  it("удаление столбца единственной ячейки строки под rowspan: JSON проходит схему", () => {
    const tall = {
      type: "tableCell",
      attrs: { colspan: 1, rowspan: 2, colwidth: null },
      content: [{ type: "paragraph", content: [text("A")] }],
    };
    const current = createEditor({
      type: "doc",
      content: [
        {
          type: "table",
          content: [row(tall, cell("B")), row(cell("C"))],
        },
      ],
    });

    current.commands.setTextSelection(getCellTextPosition(current, "C"));
    expect(current.commands.deleteColumn()).toBe(true);

    const json = current.getJSON();

    expect(getTableJson(current)?.content?.[1]).toEqual({ type: "tableRow" });
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it("вставленная <tr></tr> под rowspan: JSON проходит схему", () => {
    const current = createEditor(
      [
        "<table><tr><td rowspan='2'>A</td><td>B</td></tr><tr></tr>",
        "<tr><td>C</td><td>D</td></tr></table>",
      ].join(""),
    );

    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });
});

describe("таблица: вставленные ширины из <colgroup>", () => {
  it("ширина берётся по номеру столбца с учётом colspan слева и <col span>", () => {
    const current = createEditor(
      [
        "<table>",
        "<colgroup><col width='100'><col width='64' span='2'><col width='300'></colgroup>",
        "<tr><td colspan='2'>A</td><td>B</td><td>C</td></tr>",
        "</table>",
      ].join(""),
    );
    const cells = (getTableJson(current)?.content?.[0]?.content ?? []).map(
      (tableCell) => tableCell.attrs?.["colwidth"],
    );

    expect(cells).toEqual([[100, 64], [64], [300]]);
  });

  it("rowspan сверху сдвигает ячейку строки ниже на её настоящий столбец", () => {
    const current = createEditor(
      [
        "<table>",
        "<colgroup><col width='100'><col width='200'></colgroup>",
        "<tr><td rowspan='2'>A</td><td>B</td></tr>",
        "<tr><td>C</td></tr>",
        "</table>",
      ].join(""),
    );
    const rows = getTableJson(current)?.content ?? [];

    expect(rows[1]?.content?.[0]?.attrs?.["colwidth"]).toEqual([200]);
  });
});

describe("таблица: rowspan в пределах после изменения", () => {
  it.each([
    [1.5, 1],
    [0, 1],
    [-2, 1],
  ])(
    "rowspan %s, записанный командой, хранится как %s",
    (rowspan, expected) => {
      const current = createEditor("<table><tr><td>A</td></tr></table>");

      current.commands.setTextSelection(3);
      current.commands.setCellAttribute("rowspan", rowspan);

      const json = current.getJSON();

      expect(
        getTableJson(current)?.content?.[0]?.content?.[0]?.attrs?.["rowspan"],
      ).toBe(expected);
      expect(documentContentValidationSchema.safeParse(json).success).toBe(
        true,
      );
    },
  );
});

describe("таблица: ширина столбца с клавиатуры", () => {
  const getColumnWidths = (current: Editor): unknown[][] => {
    return (getTableJson(current)?.content ?? []).map((tableRow) =>
      (tableRow.content ?? []).map(
        (tableCell) => tableCell.attrs?.["colwidth"],
      ),
    );
  };

  it("Wider и Narrower меняют ширину на 40px во всех ячейках столбца, в пределах 80–2000", () => {
    const current = createEditor();

    current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
    expect(canResizeColumn(current, 40)).toBe(true);
    expect(resizeColumn(current, 40)).toBe(true);
    expect(getColumnWidths(current)).toEqual([
      [[190], null],
      [[190], null],
    ]);

    resizeColumn(current, -40);
    resizeColumn(current, -40);
    resizeColumn(current, -40);
    expect(getColumnWidths(current)[0]?.[0]).toEqual([80]);
    expect(canResizeColumn(current, -40)).toBe(false);
    expect(resizeColumn(current, -40)).toBe(false);

    current.commands.setCellAttribute("colwidth", [1990]);
    resizeColumn(current, 40);
    expect(getColumnWidths(current)[1]?.[0]).toEqual([2000]);
    expect(canResizeColumn(current, 40)).toBe(false);
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  it("столбец без ширины начинает с нарисованной; объединённая ячейка получает ширину на своём месте", () => {
    const current = createEditor({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            row(cell("A"), cell("B")),
            row({
              type: "tableCell",
              attrs: { colspan: 2, rowspan: 1, colwidth: null },
              content: [{ type: "paragraph", content: [text("Merged")] }],
            }),
          ],
        },
      ],
    });

    current.commands.setTextSelection(getCellTextPosition(current, "B"));
    // jsdom рисует каждый <col> шириной 100 (заглушка getBoundingClientRect).
    resizeColumn(current, 40);
    expect(getColumnWidths(current)).toEqual([[null, [140]], [[0, 140]]]);
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  it("Reset column widths снимает ширины со всей таблицы", () => {
    const current = createEditor();

    current.commands.setTextSelection(getCellTextPosition(current, "Engineer"));
    expect(hasColumnWidths(current)).toBe(true);
    expect(resetColumnWidths(current)).toBe(true);
    expect(getColumnWidths(current)).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(hasColumnWidths(current)).toBe(false);
    expect(resetColumnWidths(current)).toBe(false);
  });

  it("пункты меню: Wider column меняет ширину, Reset недоступен без ширин", async () => {
    const { editor: current } = await renderWorkspace();

    act(() => {
      current.commands.setTextSelection(getCellTextPosition(current, "Ada"));
    });

    let menu = await openTableMenu();

    await choose(menu, "Wider column");
    expect(getColumnWidths(current)[0]?.[0]).toEqual([190]);

    menu = await openTableMenu();
    await choose(menu, "Reset column widths");
    expect(hasColumnWidths(current)).toBe(false);

    menu = await openTableMenu();
    expect(
      getMenuItems(menu).find(
        (item) => item.textContent === "Reset column widths",
      ),
    ).toHaveAttribute("aria-disabled", "true");
  });
});
