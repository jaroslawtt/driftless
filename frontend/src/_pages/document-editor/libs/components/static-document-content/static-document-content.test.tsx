import { render, screen } from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getDocumentExtensions } from "../../extensions/extensions";
import { addTrailingParagraph } from "../../helpers/helpers";
import { DocumentWorkspace } from "../document-workspace/document-workspace";
import { StaticDocumentContent } from "./static-document-content";

// Высота документа до маунта и после (editor-polish/01): статичный рендер
// рисует пустую строку той же высоты, что редактор, и тот же пустой абзац в
// конце, что TrailingNode из StarterKit.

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

const editors: Editor[] = [];

const createEditor = (content: JSONContent): Editor => {
  // С элементом: без него Tiptap не создаёт DOM редактора.
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: getDocumentExtensions(""),
    content,
  });

  editors.push(editor);

  return editor;
};

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.destroy();
  });
});

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

const paragraph = (...content: JSONContent[]): JSONContent => {
  return content.length === 0
    ? { type: "paragraph" }
    : { type: "paragraph", content };
};

const TITLE = {
  type: "heading",
  attrs: { level: 1 },
  content: [text("Title")],
} satisfies JSONContent;

const cell = (type: string, ...content: JSONContent[]): JSONContent => {
  return {
    type,
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content,
  };
};

const TABLE = {
  type: "table",
  content: [
    {
      type: "tableRow",
      content: [
        cell("tableHeader", paragraph(text("A"))),
        cell("tableHeader", paragraph()),
      ],
    },
    {
      type: "tableRow",
      content: [cell("tableCell", paragraph()), cell("tableCell", paragraph())],
    },
  ],
} satisfies JSONContent;

const ENDINGS = {
  "пустым абзацем": paragraph(),
  "абзацем с текстом": paragraph(text("End")),
  разделителем: { type: "horizontalRule" },
  callout: {
    type: "callout",
    attrs: { variant: "info" },
    content: [paragraph(text("Note"))],
  },
  таблицей: TABLE,
  "блоком кода": {
    type: "codeBlock",
    attrs: { language: "plaintext" },
    content: [text("let a = 1;")],
  },
  списком: {
    type: "bulletList",
    content: [{ type: "listItem", content: [paragraph(text("Point"))] }],
  },
  заголовком: {
    type: "heading",
    attrs: { level: 2 },
    content: [text("Section")],
  },
} satisfies Record<string, JSONContent>;

const documentEndingWith = (block: JSONContent): JSONContent => {
  return { type: "doc", content: [TITLE, paragraph(text("Intro")), block] };
};

const renderStatic = (
  content: JSONContent,
  hasPlaceholders = false,
): HTMLElement => {
  const container = document.createElement("div");

  container.innerHTML = renderToStaticMarkup(
    <StaticDocumentContent
      content={content}
      extensions={getDocumentExtensions("")}
      editedLabel=""
      hasPlaceholders={hasPlaceholders}
    />,
  );

  const root = container.querySelector<HTMLElement>(".document-content");

  if (root === null) {
    throw new Error("No .document-content in the static render");
  }

  return root;
};

const TRAILING_BREAK = "br.ProseMirror-trailingBreak";
// Строки с двойными кавычками внутри линтер и Prettier переписывают друг
// другу по кругу, поэтому кавычка собирается здесь.
const QUOTE = String.fromCodePoint(34);
const BREAK_HTML = `<br class=${QUOTE}ProseMirror-trailingBreak${QUOTE}>`;

describe("статичный рендер: пустая строка той же высоты, что в редакторе", () => {
  it("пустой абзац и пустой заголовок несут br.ProseMirror-trailingBreak", () => {
    const root = renderStatic({
      type: "doc",
      content: [{ type: "heading", attrs: { level: 1 } }, paragraph()],
    });

    expect(root.innerHTML).toBe(`<h1>${BREAK_HTML}</h1><p>${BREAK_HTML}</p>`);
  });

  it("с подсказками br стоит после них, как в редакторе", () => {
    const root = renderStatic(
      { type: "doc", content: [{ type: "heading", attrs: { level: 1 } }] },
      true,
    );

    expect(root.querySelector("h1")?.className).toBe("is-empty");
    expect(root.querySelector(`h1 > ${TRAILING_BREAK}`)).not.toBeNull();
  });

  it("абзац с текстом br не несёт; абзац, кончающийся переводом строки, несёт", () => {
    const root = renderStatic({
      type: "doc",
      content: [
        paragraph(text("Line")),
        paragraph(text("Line"), { type: "hardBreak" }),
      ],
    });

    expect(root.innerHTML).toBe(`<p>Line</p><p>Line<br>${BREAK_HTML}</p>`);
  });

  it("число br.ProseMirror-trailingBreak совпадает с DOM редактора", () => {
    const content = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 } },
        paragraph(),
        paragraph(text("Text")),
        paragraph(text("Break"), { type: "hardBreak" }),
        {
          type: "callout",
          attrs: { variant: "info" },
          content: [paragraph(), paragraph(text("Note"))],
        },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [paragraph()] }],
        },
        TABLE,
        paragraph(),
      ],
    } satisfies JSONContent;
    const editor = createEditor(content);
    const inEditor = editor.view.dom.querySelectorAll(TRAILING_BREAK).length;

    expect(inEditor).toBe(9);
    expect(renderStatic(content).querySelectorAll(TRAILING_BREAK)).toHaveLength(
      inEditor,
    );
  });
});

describe("пустой абзац в конце документа, как у TrailingNode", () => {
  it.each(Object.entries(ENDINGS))(
    "документ, который кончается %s: тот же JSON, что у редактора после первой транзакции",
    (_name, block) => {
      const content = documentEndingWith(block);
      const editor = createEditor(content);

      editor.view.dispatch(editor.state.tr);

      expect(createEditor(addTrailingParagraph(content)).getJSON()).toEqual(
        editor.getJSON(),
      );
    },
  );

  it.each(Object.entries(ENDINGS))(
    "документ, который кончается %s: последняя строка до маунта и после одна и та же, правки нет",
    async (_name, block) => {
      const content = documentEndingWith(block);
      const onEdit = vi.fn();
      const workspace = (
        <DocumentWorkspace
          title="Title"
          editedLabel=""
          createdLabel="Created 14 Sep"
          content={content}
          onEdit={onEdit}
        />
      );
      const container = document.createElement("div");

      container.innerHTML = renderToStaticMarkup(workspace);

      const staticBlocks =
        container.querySelector(".document-content")?.children;
      const staticLast = staticBlocks?.item(staticBlocks.length - 1);

      expect(staticLast?.tagName).toBe("P");

      render(workspace);

      const textbox = await screen.findByRole("textbox", {
        name: "Document text",
      });
      const editor = (textbox as HTMLElement & { editor: Editor }).editor;

      expect(textbox.children).toHaveLength(staticBlocks?.length ?? 0);
      // isEqualNode: те же узлы и атрибуты, порядок атрибутов не важен.
      expect(
        staticLast !== null &&
          staticLast !== undefined &&
          textbox.lastElementChild?.isEqualNode(staticLast),
      ).toBe(true);

      // Первая транзакция читателя (курсор поставлен) документ не меняет.
      const before = editor.getJSON();

      editor.commands.setTextSelection(1);

      expect(editor.getJSON()).toEqual(before);
      expect(onEdit).not.toHaveBeenCalled();
    },
  );
});
