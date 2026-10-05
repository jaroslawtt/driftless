import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import { isInDocumentTitle } from "../helpers/helpers";
import { getDocumentExtensions } from "./get-document-extensions";

// Enter в названии документа (editor-polish/01): в начале непустого названия
// он добавляет пустой абзац под названием, а не над ним, и название остаётся
// первой строкой. В середине и в конце названия, в пустом названии —
// прежнее поведение.

let editor: Editor | null = null;

const createEditor = (content: JSONContent): Editor => {
  editor = new Editor({
    extensions: getDocumentExtensions("", { isEditable: true }),
    content,
  });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

// Нажатие клавиши так, как его получает ProseMirror; true — клавишу
// обработал редактор.
const press = (current: Editor, key: string): boolean => {
  return (
    current.view.someProp("handleKeyDown", (handleKeyDown) => {
      return handleKeyDown(current.view, new KeyboardEvent("keydown", { key }));
    }) ?? false
  );
};

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

const heading = (value?: string): JSONContent => {
  return {
    type: "heading",
    attrs: { level: 1 },
    ...(value === undefined ? {} : { content: [text(value)] }),
  };
};

const paragraph = (value?: string): JSONContent => {
  return {
    type: "paragraph",
    ...(value === undefined ? {} : { content: [text(value)] }),
  };
};

const DOCUMENT = {
  type: "doc",
  content: [heading("Weekly plan"), paragraph("Body")],
} satisfies JSONContent;

// Блоки верхнего уровня: тип и текст.
const describeBlocks = (current: Editor): string[] => {
  const blocks: string[] = [];

  current.state.doc.forEach((block) => {
    blocks.push(`${block.type.name}:${block.textContent}`);
  });

  return blocks;
};

// Номер блока верхнего уровня под курсором и смещение курсора в нём.
const getCaret = (current: Editor): { block: number; offset: number } => {
  const { $from } = current.state.selection;

  return { block: $from.index(0), offset: $from.parentOffset };
};

describe("Enter в начале названия", () => {
  it("добавляет пустой абзац под названием и ставит курсор в него", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection(1);

    expect(press(current, "Enter")).toBe(true);
    expect(describeBlocks(current)).toEqual([
      "heading:Weekly plan",
      "paragraph:",
      "paragraph:Body",
    ]);
    expect(current.state.doc.firstChild?.attrs["level"]).toBe(1);
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
    expect(current.state.selection.empty).toBe(true);
    // Курсор уже не в названии: меню «/» там снова открывается.
    expect(
      isInDocumentTitle(current.state.doc, current.state.selection.from),
    ).toBe(false);
  });

  it("второй Enter добавляет ещё строку, название остаётся первым", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection(1);
    press(current, "Enter");
    press(current, "Enter");

    expect(describeBlocks(current)).toEqual([
      "heading:Weekly plan",
      "paragraph:",
      "paragraph:",
      "paragraph:Body",
    ]);
    expect(getCaret(current)).toEqual({ block: 2, offset: 0 });
  });

  it("одна правка: Undo возвращает документ и курсор в название", () => {
    const current = createEditor(DOCUMENT);
    const before = current.getJSON();

    current.commands.setTextSelection(1);
    press(current, "Enter");
    current.commands.undo();

    expect(current.getJSON()).toEqual(before);
    expect(getCaret(current)).toEqual({ block: 0, offset: 0 });
  });

  it("выделение от начала до середины названия удаляется, абзац — под названием", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection({ from: 1, to: 1 + "Weekly ".length });

    expect(press(current, "Enter")).toBe(true);
    expect(describeBlocks(current)).toEqual([
      "heading:plan",
      "paragraph:",
      "paragraph:Body",
    ]);
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
  });

  it("в документе из одного названия абзац встаёт под ним", () => {
    const current = createEditor({ type: "doc", content: [heading("Solo")] });

    current.commands.setTextSelection(1);
    press(current, "Enter");

    expect(describeBlocks(current)[0]).toBe("heading:Solo");
    expect(describeBlocks(current)[1]).toBe("paragraph:");
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
  });
});

describe("Enter в остальных местах названия — как раньше", () => {
  it("в середине: название делится, первая часть остаётся первой строкой", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection(1 + "Weekly".length);
    press(current, "Enter");

    expect(describeBlocks(current)).toEqual([
      "heading:Weekly",
      "heading: plan",
      "paragraph:Body",
    ]);
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
  });

  it("в конце: пустой абзац под названием, курсор в нём", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection(1 + "Weekly plan".length);
    press(current, "Enter");

    expect(describeBlocks(current)).toEqual([
      "heading:Weekly plan",
      "paragraph:",
      "paragraph:Body",
    ]);
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
  });

  it("в пустом названии: название остаётся пустым первым блоком (BlankDocumentTitle)", () => {
    const current = createEditor({
      type: "doc",
      content: [heading(), paragraph()],
    });

    current.commands.setTextSelection(1);
    press(current, "Enter");

    expect(describeBlocks(current)).toEqual([
      "heading:",
      "paragraph:",
      "paragraph:",
    ]);
    expect(current.state.doc.firstChild?.attrs["level"]).toBe(1);
    expect(getCaret(current)).toEqual({ block: 1, offset: 0 });
  });

  it("в начале абзаца под названием: строка встаёт над абзацем, название не трогается", () => {
    const current = createEditor(DOCUMENT);

    current.commands.setTextSelection(
      (current.state.doc.firstChild?.nodeSize ?? 0) + 1,
    );
    press(current, "Enter");

    expect(describeBlocks(current)).toEqual([
      "heading:Weekly plan",
      "paragraph:",
      "paragraph:Body",
    ]);
    expect(getCaret(current)).toEqual({ block: 2, offset: 0 });
  });
});
