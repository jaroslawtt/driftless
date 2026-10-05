import { Node } from "@tiptap/pm/model";
import { getSchema, type JSONContent } from "@tiptap/react";
import { describe, expect, it } from "vitest";
import { getDocumentExtensions } from "../extensions/extensions";
import { getBlockPlaceholder } from "./get-block-placeholder.helper";
import { isDocumentBlank } from "./is-document-blank.helper";

const schema = getSchema(getDocumentExtensions(""));

const toNode = (content: JSONContent[]): Node => {
  return Node.fromJSON(schema, { type: "doc", content });
};

const text = (value: string): JSONContent[] => [{ type: "text", text: value }];

const EMPTY_TITLE = { type: "heading", attrs: { level: 1 } };
const EMPTY_PARAGRAPH = { type: "paragraph" };

describe("isDocumentBlank", () => {
  it.each([
    ["пустые заголовок и абзац", [EMPTY_TITLE, EMPTY_PARAGRAPH], true],
    ["только пустой абзац", [EMPTY_PARAGRAPH], true],
    [
      "текст в заголовке",
      [{ ...EMPTY_TITLE, content: text("Q4") }, EMPTY_PARAGRAPH],
      false,
    ],
    [
      "текст в абзаце",
      [EMPTY_TITLE, { ...EMPTY_PARAGRAPH, content: text("Hi") }],
      false,
    ],
    // Пустой список — уже что-то, что автор сделал сам.
    [
      "пустой маркированный список",
      [
        EMPTY_TITLE,
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [EMPTY_PARAGRAPH] }],
        },
      ],
      false,
    ],
    // Блок кода — тоже textblock, но пустой блок кода автор вставил сам:
    // шаблоны должны уйти, toolbar — ожить (rich-text/04, «Решения»).
    [
      "пустой блок кода под пустым названием",
      [EMPTY_TITLE, { type: "codeBlock", attrs: { language: "plaintext" } }],
      false,
    ],
    [
      "только пустой блок кода",
      [{ type: "codeBlock", attrs: { language: "typescript" } }],
      false,
    ],
    // Пустую таблицу тоже вставил автор (rich-text/05): документ не пуст.
    [
      "пустая таблица под пустым названием",
      [
        EMPTY_TITLE,
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [EMPTY_PARAGRAPH] },
                { type: "tableHeader", content: [EMPTY_PARAGRAPH] },
              ],
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [EMPTY_PARAGRAPH] },
                { type: "tableCell", content: [EMPTY_PARAGRAPH] },
              ],
            },
          ],
        },
      ],
      false,
    ],
    [
      "пустой заголовок второго уровня",
      [EMPTY_TITLE, { type: "heading", attrs: { level: 2 } }],
      true,
    ],
  ])("%s → %s", (_, content, expected) => {
    expect(isDocumentBlank(toNode(content))).toBe(expected);
  });
});

describe("getBlockPlaceholder", () => {
  it.each([
    ["пустой H1", EMPTY_TITLE, "Untitled"],
    ["пустой H2", { type: "heading", attrs: { level: 2 } }, ""],
    ["пустой абзац", EMPTY_PARAGRAPH, "Start writing"],
    ["H1 с текстом", { ...EMPTY_TITLE, content: text("Q4") }, ""],
    ["абзац с текстом", { ...EMPTY_PARAGRAPH, content: text("Hi") }, ""],
  ])("%s → «%s»", (_, block, expected) => {
    const node = toNode([block]).firstChild;

    expect(node).not.toBeNull();
    expect(getBlockPlaceholder(node as Node)).toBe(expected);
  });
});
