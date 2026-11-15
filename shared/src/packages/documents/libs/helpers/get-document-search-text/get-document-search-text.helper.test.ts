import { describe, expect, it } from "vitest";
import { DocumentValidationRule } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentListItemNode,
  type DocumentParagraphNode,
} from "../../types/types";
import { getDocumentSearchText } from "./get-document-search-text.helper";

const doc = (...content: DocumentBlockNode[]): DocumentContent => {
  return { type: "doc", content };
};

const paragraph = (text: string): DocumentParagraphNode => {
  return { type: "paragraph", content: [{ type: "text", text }] };
};

const heading = (text: string): DocumentBlockNode => {
  return {
    type: "heading",
    attrs: { level: 1 },
    content: [{ type: "text", text }],
  };
};

describe("getDocumentSearchText", () => {
  it("пустой документ — пустая строка", () => {
    expect(getDocumentSearchText(doc())).toBe("");
    expect(getDocumentSearchText(doc({ type: "paragraph" }))).toBe("");
  });

  it("заголовок и абзацы входят в порядке документа через пробел", () => {
    expect(
      getDocumentSearchText(doc(heading("Plan"), paragraph("Monday  plan"))),
    ).toBe("Plan Monday plan");
  });

  it("списки, чек-листы, цитаты и callout входят", () => {
    const item = (text: string): DocumentListItemNode => ({
      type: "listItem",
      content: [paragraph(text)],
    });

    expect(
      getDocumentSearchText(
        doc(
          { type: "bulletList", content: [item("one"), item("two")] },
          { type: "blockquote", content: [paragraph("quote")] },
          {
            type: "callout",
            attrs: { variant: "info" },
            content: [paragraph("note")],
          },
        ),
      ),
    ).toBe("one two quote note");
  });

  it("ячейки таблицы идут по строкам слева направо", () => {
    const cell = (text: string) => ({
      type: "tableCell" as const,
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [paragraph(text)],
    });

    expect(
      getDocumentSearchText(
        doc({
          type: "table",
          content: [
            { type: "tableRow", content: [cell("a1"), cell("b1")] },
            { type: "tableRow", content: [cell("a2"), cell("b2")] },
          ],
        }),
      ),
    ).toBe("a1 b1 a2 b2");
  });

  it("код входит, переводы строк схлопываются", () => {
    expect(
      getDocumentSearchText(
        doc(paragraph("before"), {
          type: "codeBlock",
          attrs: { language: "typescript" },
          content: [{ type: "text", text: "const x =\n  1;" }],
        }),
      ),
    ).toBe("before const x = 1;");
  });

  it("вырезает метки U+E000 и U+E001", () => {
    expect(getDocumentSearchText(doc(paragraph("abc")))).toBe("a b c");
  });

  it("приводит к NFC", () => {
    expect(getDocumentSearchText(doc(paragraph("é")))).toBe("é");
  });

  it("длинный текст обрезается по границе слова", () => {
    const max = DocumentValidationRule.SEARCH_TEXT_MAX_LENGTH;
    const word = "abcdefghi ";
    const text = getDocumentSearchText(
      doc(paragraph(word.repeat(Math.ceil(max / word.length) + 5))),
    );

    expect(text.length).toBeLessThanOrEqual(max);
    expect(text.endsWith("abcdefghi")).toBe(true);
  });

  it("обрезка не делит эмодзи", () => {
    const max = DocumentValidationRule.SEARCH_TEXT_MAX_LENGTH;
    const text = getDocumentSearchText(doc(paragraph("😀".repeat(max))));

    expect(Array.from(text).length).toBeLessThanOrEqual(max);
    expect(Array.from(text).every((char) => char === "😀")).toBe(true);
  });
});
