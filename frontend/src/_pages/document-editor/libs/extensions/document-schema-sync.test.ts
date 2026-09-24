import {
  documentContentValidationSchema,
  DocumentMarkType,
  DocumentNodeType,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import { getDocumentExtensions } from "./get-document-extensions";

// Схема содержимого на сервере (shared) и набор расширений редактора должны
// меняться вместе (ADR-0007, решение 4): новое расширение без правки схемы
// дало бы 422 на каждое сохранение документа, где оно встречается. Здесь
// строится настоящий редактор из getDocumentExtensions и сверяется с тем,
// что разрешает shared.

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

// Все блоки и метки, которые умеет редактор: заголовки трёх уровней, цитата
// с абзацем внутри, маркированный и нумерованный списки (с номером начала и
// стилем, с нечисловым номером и чужим стилем, с вложенным списком),
// чек-лист с отмеченным и неотмеченным пунктом, перенос строки и все метки,
// ссылка тоже.
const EVERY_BLOCK_AND_MARK_HTML = [
  "<h1>Title</h1>",
  "<h2>Section</h2>",
  "<h3>Subsection</h3>",
  "<p>",
  "<strong>bold</strong> <em>italic</em> <s>strike</s> <u>underline</u>",
  "<br>",
  `<a ${attribute("href", "https://example.com")}>link</a>`,
  "</p>",
  "<blockquote><p>Quote</p></blockquote>",
  "<ul><li><p>Bullet</p><ul><li><p>Nested bullet</p></li></ul></li></ul>",
  `<ol ${attribute("start", "3")} ${attribute("type", "a")}><li><p>Third</p>`,
  "<ol><li><p>Nested number</p></li></ol></li></ol>",
  `<ol ${attribute("start", "x")} ${attribute("type", "disc")}>`,
  "<li><p>Unparsed start and style</p></li></ol>",
  `<ul ${attribute("data-type", "taskList")}>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "true")}><p>Done</p></li>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "false")}><p>To do</p></li>`,
  "</ul>",
].join("");

let editor: Editor | null = null;

const createEditor = (content?: string): Editor => {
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

const sorted = (values: Iterable<string>): string[] => {
  return [...values].sort();
};

// Типы узлов и меток, встреченные в JSON документа.
const collectTypes = (
  node: JSONContent,
  types = { nodes: new Set<string>(), marks: new Set<string>() },
): { nodes: Set<string>; marks: Set<string> } => {
  if (node.type !== undefined) {
    types.nodes.add(node.type);
  }

  for (const mark of node.marks ?? []) {
    types.marks.add(mark.type);
  }

  for (const child of node.content ?? []) {
    collectTypes(child, types);
  }

  return types;
};

describe("схема редактора и схема содержимого shared", () => {
  it("типы узлов редактора совпадают с разрешёнными в shared", () => {
    const { schema } = createEditor();

    expect(sorted(Object.keys(schema.nodes))).toEqual(
      sorted(Object.values(DocumentNodeType)),
    );
  });

  it("типы меток редактора совпадают с разрешёнными в shared", () => {
    const { schema } = createEditor();

    expect(sorted(Object.keys(schema.marks))).toEqual(
      sorted(Object.values(DocumentMarkType)),
    );
  });

  it("getJSON() документа со всеми блоками и метками проходит схему shared", () => {
    const json = createEditor(EVERY_BLOCK_AND_MARK_HTML).getJSON();
    const result = documentContentValidationSchema.safeParse(json);

    expect(result.error?.issues).toBeUndefined();
    expect(result.success).toBe(true);

    // Документ и правда содержит всё, что разрешено: иначе проверка выше
    // пропустила бы тип, которого в нём просто нет.
    const types = collectTypes(json);

    expect(sorted(types.nodes)).toEqual(
      sorted(Object.values(DocumentNodeType)),
    );
    expect(sorted(types.marks)).toEqual(
      sorted(Object.values(DocumentMarkType)),
    );
  });

  // Tiptap сам писал бы start: NaN и type: "disc" — и сохранение такого
  // документа получало бы 422.
  it("нумерованный список: нечисловой номер — 1, чужой стиль — null", () => {
    const json = createEditor(EVERY_BLOCK_AND_MARK_HTML).getJSON();
    const attributes = (json.content ?? [])
      .filter((block) => block.type === DocumentNodeType.ORDERED_LIST)
      .map((block) => block.attrs);

    expect(attributes).toEqual([
      { start: 3, type: "a" },
      { start: 1, type: null },
    ]);
  });
});
