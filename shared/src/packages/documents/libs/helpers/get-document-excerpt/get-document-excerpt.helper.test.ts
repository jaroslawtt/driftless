import { describe, expect, it } from "vitest";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentParagraphNode,
} from "../../types/types";
import { getDocumentExcerpt } from "./get-document-excerpt.helper";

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

describe("getDocumentExcerpt", () => {
  it("пустой документ — пустая строка", () => {
    expect(getDocumentExcerpt(doc())).toBe("");
    expect(getDocumentExcerpt(doc({ type: "paragraph" }))).toBe("");
  });

  it("документ из одного заголовка — пустая строка: заголовок уже в title", () => {
    expect(getDocumentExcerpt(doc(heading("Weekly plan")))).toBe("");
  });

  it("пропускает только первый заголовок, следующие входят в текст", () => {
    expect(
      getDocumentExcerpt(
        doc(heading("Plan"), paragraph("Monday"), heading("Notes")),
      ),
    ).toBe("Monday Notes");
  });

  it("текст до первого заголовка тоже входит", () => {
    expect(getDocumentExcerpt(doc(paragraph("Intro"), heading("Plan")))).toBe(
      "Intro",
    );
  });

  it("склеивает блоки через пробел и схлопывает пробелы, переносы и hardBreak", () => {
    expect(
      getDocumentExcerpt(
        doc(
          paragraph("  one\n\ttwo  "),
          {
            type: "paragraph",
            content: [
              { type: "text", text: "three" },
              { type: "hardBreak" },
              { type: "text", text: "four​" },
            ],
          },
          {
            type: "bulletList",
            content: [{ type: "listItem", content: [paragraph("five")] }],
          },
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [paragraph("six")],
              },
            ],
          },
          { type: "blockquote", content: [paragraph("seven")] },
        ),
      ),
    ).toBe("one two three four five six seven");
  });

  it("текст ровно в 160 символов не обрезается", () => {
    const text = "a".repeat(160);

    expect(getDocumentExcerpt(doc(paragraph(text)))).toBe(text);
  });

  it("длинный текст — первые 160 символов и многоточие", () => {
    const excerpt = getDocumentExcerpt(doc(paragraph("b".repeat(1000))));

    expect(excerpt).toBe(`${"b".repeat(160)}…`);
  });

  it("не оставляет пробел перед многоточием", () => {
    const excerpt = getDocumentExcerpt(
      doc(paragraph(`${"c".repeat(159)} ${"d".repeat(10)}`)),
    );

    expect(excerpt).toBe(`${"c".repeat(159)}…`);
  });

  it("режет по кодовым точкам: эмодзи на границе не распадается на половинки", () => {
    const excerpt = getDocumentExcerpt(
      doc(paragraph(`${"e".repeat(159)}😀😀`)),
    );

    expect(excerpt).toBe(`${"e".repeat(159)}😀…`);
    expect(Array.from(excerpt)).toHaveLength(161);
  });

  it.each([
    ["семья", "👨‍👩‍👧‍👦"],
    ["флаг", "🇺🇦"],
    ["оттенок кожи", "👍🏽"],
  ])("эмодзи (%s) на границе уходит целиком, а не половиной", (_, emoji) => {
    const excerpt = getDocumentExcerpt(
      doc(paragraph(`${"f".repeat(159)}${emoji}g`)),
    );

    expect(excerpt).toBe(`${"f".repeat(159)}…`);
  });

  it("эмодзи-семья внутри лимита сохраняет ZWJ", () => {
    expect(getDocumentExcerpt(doc(paragraph("Trip 👨‍👩‍👧‍👦")))).toBe("Trip 👨‍👩‍👧‍👦");
  });

  it("callout отдаёт свои абзацы и списки, разделитель — ничего", () => {
    expect(
      getDocumentExcerpt(
        doc(
          heading("Plan"),
          paragraph("before"),
          { type: "horizontalRule" },
          {
            type: "callout",
            attrs: { variant: "warning" },
            content: [
              paragraph("note"),
              {
                type: "bulletList",
                content: [{ type: "listItem", content: [paragraph("item")] }],
              },
            ],
          },
          { type: "horizontalRule" },
          paragraph("after"),
        ),
      ),
    ).toBe("before note item after");
  });
});
