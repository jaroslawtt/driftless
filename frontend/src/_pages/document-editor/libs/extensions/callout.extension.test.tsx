import {
  documentContentValidationSchema,
  sanitizeDocumentContent,
} from "@shared/index";
import { act, waitFor, within } from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/react";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { DOCUMENT_INSERT_ITEMS } from "../constants/constants";
import { canInsertItem, runInsertItem, setCallout } from "../helpers/helpers";
import { type DocumentInsertItem } from "../types/types";
import { getDocumentExtensions } from "./get-document-extensions";

// Разделитель и callout в редакторе (ADR-0009, решения 1, 3 и 9): вставка из
// HTML, клавиши Enter и Backspace, смена варианта, статичный рендер до
// маунта и режим чтения.

beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

vi.mock("~/packages/documents/documents", () => ({
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

let editor: Editor | null = null;

const createEditor = (content?: JSONContent | string): Editor => {
  editor = new Editor({
    extensions: getDocumentExtensions(""),
    ...(content === undefined ? {} : { content }),
  });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

// Вставка из буфера так, как её разбирает ProseMirror. В jsdom нет
// ClipboardEvent, который pasteHTML создаёт сам, поэтому событие передаётся.
const paste = (current: Editor, html: string): void => {
  current.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
};

// Нажатие клавиши так, как его получает ProseMirror.
const press = (current: Editor, key: string): void => {
  current.view.someProp("handleKeyDown", (handleKeyDown) => {
    return handleKeyDown(current.view, new KeyboardEvent("keydown", { key }));
  });
};

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

// Абзац и заголовок так, как их пишет editor.getJSON(): TextAlign
// (rich-text/03) ставит textAlign: null на каждый.
const paragraph = (value?: string): JSONContent => {
  return value === undefined
    ? { type: "paragraph", attrs: { textAlign: null } }
    : { type: "paragraph", attrs: { textAlign: null }, content: [text(value)] };
};

const callout = (variant: string, ...content: JSONContent[]): JSONContent => {
  return { type: "callout", attrs: { variant }, content };
};

const doc = (...content: JSONContent[]): JSONContent => {
  return { type: "doc", content };
};

const TITLE: JSONContent = {
  type: "heading",
  attrs: { level: 1, textAlign: null },
  content: [text("Title")],
};

// Позиция внутри блока: start — начало текста index-го ребёнка callout,
// стоящего в документе на месте calloutIndex.
const positionInCallout = (
  current: Editor,
  calloutIndex: number,
  childIndex: number,
): number => {
  let position = 0;

  for (let index = 0; index < calloutIndex; index += 1) {
    position += current.state.doc.child(index).nodeSize;
  }

  const node = current.state.doc.child(calloutIndex);

  // Внутрь callout.
  position += 1;

  for (let index = 0; index < childIndex; index += 1) {
    position += node.child(index).nodeSize;
  }

  // Внутрь абзаца.
  return position + 1;
};

// Начало текста блока верхнего уровня с номером index.
const positionInDocument = (current: Editor, index: number): number => {
  let position = 0;

  for (let current_ = 0; current_ < index; current_ += 1) {
    position += current.state.doc.child(current_).nodeSize;
  }

  return position + 1;
};

describe("callout: вставленный HTML", () => {
  it.each([
    ["danger", "info"],
    ["", "info"],
    ["warning", "warning"],
    ["info", "info"],
  ])("data-variant=%j становится %j", (variant, expected) => {
    const current = createEditor(doc(TITLE, paragraph()));

    current.commands.setTextSelection(current.state.doc.content.size - 1);
    paste(
      current,
      `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", variant)}><p>Pasted</p></aside>`,
    );

    const json = current.getJSON();
    const pasted = json.content?.find((block) => block.type === "callout");

    expect(pasted?.attrs).toEqual({ variant: expected });
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it("aside без data-variant — info; заголовок внутри не остаётся в callout", () => {
    const json = createEditor(
      `<h1>T</h1><aside ${attribute("data-type", "callout")}><p>a</p><h2>b</h2></aside>`,
    ).getJSON();

    expect(json.content?.[1]).toMatchObject({
      type: "callout",
      attrs: { variant: "info" },
    });
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  const LIST_FIRST_HTML = `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "warning")}><ul><li><p>Point</p></li></ul><p>Text</p></aside>`;
  const NESTED_HTML = `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "warning")}><aside ${attribute("data-type", "callout")}><p>Inner</p></aside><p>Outer</p></aside>`;

  const LIST_FIRST = callout(
    "warning",
    paragraph(),
    {
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph("Point")] }],
    },
    paragraph("Text"),
  );
  const NESTED = callout("warning", paragraph("Inner"), paragraph("Outer"));

  // Два пути разбора HTML: содержимое при создании редактора и вставка.
  const parseByContent = (html: string): JSONContent[] => {
    return (
      createEditor(`<h1>Title</h1>${html}<p>After</p>`).getJSON().content ?? []
    );
  };

  const parseByPaste = (html: string): JSONContent[] => {
    const current = createEditor(doc(TITLE, paragraph(), paragraph("After")));

    current.commands.setTextSelection(positionInDocument(current, 1));
    paste(current, html);

    return current.getJSON().content ?? [];
  };

  it.each([
    ["содержимое", parseByContent],
    ["вставка", parseByPaste],
  ])(
    "%s: callout, который начинается списком, остаётся callout с пустым абзацем первым",
    (_path, parse) => {
      const content = parse(LIST_FIRST_HTML);

      expect(content.filter((block) => block.type === "callout")).toEqual([
        LIST_FIRST,
      ]);
      expect(
        documentContentValidationSchema.safeParse(doc(...content)).success,
      ).toBe(true);
    },
  );

  it.each([
    ["содержимое", parseByContent],
    ["вставка", parseByPaste],
  ])(
    "%s: вложенный callout отдаёт блоки внешнему, пустого callout нет",
    (_path, parse) => {
      const content = parse(NESTED_HTML);

      expect(content.filter((block) => block.type === "callout")).toEqual([
        NESTED,
      ]);
      expect(
        documentContentValidationSchema.safeParse(doc(...content)).success,
      ).toBe(true);
    },
  );
});

describe("callout: выравнивание и выделение внутри (rich-text/03)", () => {
  it("абзац в callout выравнивается и выделяется, JSON проходит схему, sanitize их сохраняет", () => {
    const current = createEditor(
      `<h1>T</h1><aside ${attribute("data-type", "callout")} ${attribute("data-variant", "warning")}><p ${attribute("style", "text-align: center")}><mark ${attribute("data-color", "blue")}>Marked</mark></p></aside><p>After</p>`,
    );
    const json = current.getJSON();

    expect(json.content?.[1]).toEqual({
      type: "callout",
      attrs: { variant: "warning" },
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "center" },
          content: [
            {
              type: "text",
              text: "Marked",
              marks: [{ type: "highlight", attrs: { color: "blue" } }],
            },
          ],
        },
      ],
    });

    const parsed = documentContentValidationSchema.safeParse(json);

    expect(parsed.success).toBe(true);
    expect(
      parsed.success ? sanitizeDocumentContent(parsed.data).content[1] : null,
    ).toEqual(json.content?.[1]);
  });

  it("команда выравнивания работает на абзаце внутри callout", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("Note")), paragraph("After")),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 0) + 1);
    current.commands.setTextAlign("right");

    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", {
        type: "paragraph",
        attrs: { textAlign: "right" },
        content: [text("Note")],
      }),
    );
  });
});

describe("callout: имя для экранного диктора", () => {
  it("renderHTML даёт aria-label по варианту: Info и Warning", () => {
    const html = createEditor(
      doc(
        TITLE,
        callout("info", paragraph("a")),
        callout("warning", paragraph("b")),
        paragraph(),
      ),
    ).getHTML();

    expect(html).toContain(
      `<aside ${attribute("data-type", "callout")} ${attribute("role", "note")} ${attribute("data-variant", "info")} ${attribute("aria-label", "Info")}>`,
    );
    expect(html).toContain(
      `<aside ${attribute("data-type", "callout")} ${attribute("role", "note")} ${attribute("data-variant", "warning")} ${attribute("aria-label", "Warning")}>`,
    );
  });
});

describe("callout: клавиши", () => {
  it("Enter в пустом последнем абзаце выводит курсор из callout", () => {
    const current = createEditor(
      doc(
        TITLE,
        callout("warning", paragraph("Note"), paragraph()),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("warning", paragraph("Note")),
      paragraph(),
      paragraph("After"),
    ]);
    // Курсор в строке под callout.
    expect(current.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(current.state.selection.$from.depth).toBe(1);
    expect(current.state.selection.$from.index(0)).toBe(2);
  });

  it("Enter в пустом абзаце не в конце добавляет строку, а не делит callout", () => {
    const current = createEditor(
      doc(
        TITLE,
        callout("info", paragraph("a"), paragraph(), paragraph("b")),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("info", paragraph("a"), paragraph(), paragraph(), paragraph("b")),
      paragraph("After"),
    ]);
  });

  it("Enter в непустом абзаце делит абзац внутри callout", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("ab")), paragraph("After")),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 0) + 1);
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("info", paragraph("a"), paragraph("b")),
      paragraph("After"),
    ]);
  });

  it("Backspace в начале пустого единственного абзаца убирает callout, строка остаётся", () => {
    const current = createEditor(
      doc(TITLE, callout("warning", paragraph()), paragraph("After")),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 0));
    press(current, "Backspace");

    expect(current.getJSON().content).toEqual([
      TITLE,
      paragraph(),
      paragraph("After"),
    ]);
    expect(current.state.selection.$from.index(0)).toBe(1);
  });

  // Backspace здесь — поведение ProseMirror (joinBackward поднимает строку
  // из callout); test держит его и тогда, когда выше не текст, а разделитель.
  it("Backspace в пустом единственном абзаце callout под разделителем: строка остаётся", () => {
    const current = createEditor(
      doc(
        TITLE,
        { type: "horizontalRule" },
        callout("info", paragraph()),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 2, 0));
    press(current, "Backspace");

    expect(current.getJSON().content).toEqual([
      TITLE,
      { type: "horizontalRule" },
      paragraph(),
      paragraph("After"),
    ]);
    expect(current.state.selection.$from.index(0)).toBe(2);
    expect(current.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("Backspace в пустом абзаце, когда в callout есть ещё строки, callout не убирает", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("a"), paragraph())),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Backspace");

    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", paragraph("a")),
    );
  });
});

describe("callout: setCallout", () => {
  it("оборачивает абзац в callout, внутри callout меняет вариант", () => {
    const current = createEditor(doc(TITLE, paragraph("Note")));

    current.commands.setTextSelection(current.state.doc.content.size - 2);
    setCallout(current.chain(), "warning").run();

    expect(current.getJSON().content?.[1]).toEqual(
      callout("warning", paragraph("Note")),
    );

    setCallout(current.chain(), "info").run();

    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", paragraph("Note")),
    );
  });

  it("в заголовке и в пункте чек-листа не применяется", () => {
    const current = createEditor(
      doc(TITLE, {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [paragraph("Task")],
          },
        ],
      }),
    );

    current.commands.setTextSelection(2);
    expect(setCallout(current.can().chain(), "info").run()).toBe(false);

    current.commands.setTextSelection(current.state.doc.content.size - 4);
    expect(setCallout(current.can().chain(), "info").run()).toBe(false);
  });
});

const CHECKLIST = {
  type: "taskList",
  content: [
    {
      type: "taskItem",
      attrs: { checked: false },
      content: [paragraph("Task")],
    },
  ],
} satisfies JSONContent;

// Позиция в конце текста блока верхнего уровня с номером index, где бы
// внутри он ни был (последний текстовый блок в нём).
const endOfBlock = (current: Editor, index: number): number => {
  let position = 0;

  for (let current_ = 0; current_ < index; current_ += 1) {
    position += current.state.doc.child(current_).nodeSize;
  }

  const block = current.state.doc.child(index);

  if (block.isTextblock) {
    return position + 1 + block.content.size;
  }

  let end = position;

  block.descendants((node, offset) => {
    if (node.isTextblock) {
      end = position + 1 + offset + node.nodeSize - 1;
    }
  });

  return end;
};

const getDividerItem = (): DocumentInsertItem => {
  const item = DOCUMENT_INSERT_ITEMS.find(({ id }) => id === "horizontal-rule");

  if (item === undefined) {
    throw new Error("No Divider entry");
  }

  return item;
};

// Ввод текста так, как его получает ProseMirror: сначала правила ввода
// (handleTextInput), и только если ни одно не сработало — сам символ.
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

describe("разделитель: не в callout и не в пункте чек-листа", () => {
  it("пункт Divider не применяется в callout и в пункте чек-листа, в абзаце применяется", () => {
    const current = createEditor(
      doc(
        TITLE,
        callout("info", paragraph("Note")),
        CHECKLIST,
        paragraph("Text"),
      ),
    );
    const divider = getDividerItem();

    current.commands.setTextSelection(endOfBlock(current, 1));
    expect(canInsertItem(current, divider)).toBe(false);

    current.commands.setTextSelection(endOfBlock(current, 2));
    expect(canInsertItem(current, divider)).toBe(false);

    current.commands.setTextSelection(endOfBlock(current, 3));
    expect(canInsertItem(current, divider)).toBe(true);
  });

  it("пункт Divider в callout, выбранный всё равно, документ не меняет", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("Note")), paragraph("After")),
    );
    const before = current.getJSON();

    current.commands.setTextSelection(endOfBlock(current, 1));

    expect(runInsertItem(current, getDividerItem())).toBe(false);
    expect(current.getJSON()).toEqual(before);
  });

  it.each([
    ["---", "---"],
    ["*** ", "*** "],
    ["___ ", "___ "],
  ])("«%s» в пустой строке callout остаётся текстом", (typed, text) => {
    const current = createEditor(
      doc(
        TITLE,
        callout("warning", paragraph("Note"), paragraph()),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(endOfBlock(current, 1));
    typeText(current, typed);

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("warning", paragraph("Note"), paragraph(text)),
      paragraph("After"),
    ]);
  });

  it("«---» в пустом пункте чек-листа остаётся текстом", () => {
    const current = createEditor(
      doc(
        TITLE,
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [paragraph()],
            },
          ],
        },
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(endOfBlock(current, 1));
    typeText(current, "---");

    expect(current.getJSON().content).toEqual([
      TITLE,
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [paragraph("---")],
          },
        ],
      },
      paragraph("After"),
    ]);
  });

  it("«---» в обычной пустой строке по-прежнему становится разделителем", () => {
    const current = createEditor(doc(TITLE, paragraph(), paragraph("After")));

    current.commands.setTextSelection(endOfBlock(current, 1));
    typeText(current, "---");

    expect(current.getJSON().content?.map((block) => block.type)).toContain(
      "horizontalRule",
    );
  });

  // Правило-страж не отменяемое: Backspace после «---» (его первый шаг —
  // undoInputRule) удаляет символ как обычно, а не «отменяет» ввод в тот же
  // текст. Сам символ Backspace удаляет браузер, которого в jsdom нет.
  it("«---» в callout не оставляет отменяемого правила ввода", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph()), paragraph("After")),
    );

    current.commands.setTextSelection(endOfBlock(current, 1));
    typeText(current, "---");

    expect(current.commands.undoInputRule()).toBe(false);
    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", paragraph("---")),
    );
  });
});

const MIXED = doc(
  TITLE,
  paragraph("Intro"),
  { type: "horizontalRule" },
  callout("info", paragraph("Info"), paragraph(), {
    type: "bulletList",
    content: [{ type: "listItem", content: [paragraph("Point")] }],
  }),
  callout("warning", paragraph("Careful")),
  { type: "horizontalRule" },
  paragraph("End"),
);

describe("разделитель и callout: статичный рендер", () => {
  it("HTML до маунта совпадает с HTML редактора", () => {
    const extensions = getDocumentExtensions("");
    const current = createEditor(MIXED);
    const container = document.createElement("div");

    container.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={MIXED}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    const staticHtml = container.querySelector(".document-content")?.innerHTML;

    // getHTML() — сериализатор, без br.ProseMirror-trailingBreak, который
    // DOM редактора и статичный рендер ставят в пустую строку.
    expect(
      staticHtml?.replaceAll(/<br class=.ProseMirror-trailingBreak.>/g, ""),
    ).toBe(current.getHTML());
    expect(staticHtml).toContain("<hr>");
    expect(staticHtml).toContain(
      `<aside ${attribute("data-type", "callout")} ${attribute("role", "note")} ${attribute("data-variant", "warning")} ${attribute("aria-label", "Warning")}>`,
    );
  });
});

describe("разделитель и callout: режим чтения", () => {
  it("viewer видит оба блока до и после маунта, изменить их не может", async () => {
    const { DocumentWorkspace } =
      await import("../components/document-workspace/document-workspace");
    const workspace = (
      <DocumentWorkspace
        title="Title"
        editedLabel=""
        createdLabel="Created 14 Sep"
        content={MIXED}
        isEditable={false}
      />
    );
    const container = document.createElement("div");

    container.innerHTML = renderToString(workspace);
    document.body.append(container);

    expect(container.querySelectorAll("hr")).toHaveLength(2);
    expect(within(container).getAllByRole("note")).toHaveLength(2);
    // До маунта у каждой заметки своё имя, как в редакторе.
    expect(within(container).getByRole("note", { name: "Info" })).toBeVisible();
    expect(
      within(container).getByRole("note", { name: "Warning" }),
    ).toBeVisible();

    const consoleError = vi.spyOn(console, "error");
    const root = await act(() => hydrateRoot(container, workspace));
    const textbox = await within(container).findByRole("textbox", {
      name: "Document text",
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(textbox).toHaveAttribute("contenteditable", "false");
    expect(textbox.querySelectorAll("hr")).toHaveLength(2);
    expect(
      Array.from(within(textbox).getAllByRole("note"), (note) =>
        note.getAttribute("data-variant"),
      ),
    ).toEqual(["info", "warning"]);
    expect(
      within(textbox)
        .getAllByRole("note")
        .map((note) => note.getAttribute("aria-label")),
    ).toEqual(["Info", "Warning"]);

    const textboxEditor = (textbox as HTMLElement & { editor: Editor }).editor;

    expect(textboxEditor.isEditable).toBe(false);

    act(() => {
      root.unmount();
    });
    // useEditor уничтожает редактор через setTimeout(1) после размонтирования.
    // Тест в файле последний: без ожидания таймер мог сработать уже после
    // того, как vitest убрал jsdom, и упасть на window is not defined.
    await waitFor(() => {
      expect(textboxEditor.isDestroyed).toBe(true);
    });
    container.remove();
    consoleError.mockRestore();
  });
});
