import { describe, expect, it } from "vitest";
import { HIGHLIGHT_COLORS, TEXT_ALIGNMENTS } from "./libs/constants/constants";
import { sanitizeDocumentContent } from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import { documentContentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Выделение цветом и выравнивание (ADR-0009, решения 3 и 4): в JSON хранятся
// ключ палитры и значение выравнивания, всё прочее — 422.

const text = (value: string, marks?: unknown[]): Record<string, unknown> => {
  return marks
    ? { type: "text", text: value, marks }
    : { type: "text", text: value };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

const highlight = (color: unknown): Record<string, unknown> => {
  return { type: "highlight", attrs: { color } };
};

const alignedParagraph = (textAlign: unknown): Record<string, unknown> => {
  return { type: "paragraph", attrs: { textAlign }, content: [text("x")] };
};

const alignedHeading = (textAlign: unknown): Record<string, unknown> => {
  return {
    type: "heading",
    attrs: { level: 2, textAlign },
    content: [text("x")],
  };
};

const isValid = (content: unknown): boolean => {
  return documentContentValidationSchema.safeParse(content).success;
};

const sanitize = (content: unknown): DocumentContent => {
  return sanitizeDocumentContent(
    documentContentValidationSchema.parse(content),
  );
};

describe("схема: выделение цветом", () => {
  it.each(HIGHLIGHT_COLORS)("принимает highlight с цветом %s", (color) => {
    expect(
      isValid(
        doc({ type: "paragraph", content: [text("x", [highlight(color)])] }),
      ),
    ).toBe(true);
  });

  it.each([
    ["hex", "#ff0"],
    ["CSS с лишним свойством", "red; x: y"],
    ["CSS-цвет", "rgb(255, 0, 0)"],
    ["пустая строка", ""],
    ["null", null],
    ["число", 1],
  ])("отклоняет highlight с цветом: %s", (_name, color) => {
    expect(
      isValid(
        doc({ type: "paragraph", content: [text("x", [highlight(color)])] }),
      ),
    ).toBe(false);
  });

  it("отклоняет highlight без attrs и с лишним атрибутом", () => {
    expect(
      isValid(
        doc({
          type: "paragraph",
          content: [text("x", [{ type: "highlight" }])],
        }),
      ),
    ).toBe(false);
    expect(
      isValid(
        doc({
          type: "paragraph",
          content: [
            text("x", [
              { type: "highlight", attrs: { color: "yellow", style: "x" } },
            ]),
          ],
        }),
      ),
    ).toBe(false);
  });
});

describe("схема: выравнивание", () => {
  it.each([...TEXT_ALIGNMENTS, null])(
    "принимает textAlign %j на абзаце и на заголовке",
    (textAlign) => {
      expect(isValid(doc(alignedParagraph(textAlign)))).toBe(true);
      expect(isValid(doc(alignedHeading(textAlign)))).toBe(true);
    },
  );

  it.each(["justify", "start", "", 1])(
    "отклоняет textAlign %j на абзаце и на заголовке",
    (textAlign) => {
      expect(isValid(doc(alignedParagraph(textAlign)))).toBe(false);
      expect(isValid(doc(alignedHeading(textAlign)))).toBe(false);
    },
  );

  it("отклоняет textAlign на taskItem и на цитате", () => {
    expect(
      isValid(
        doc({
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false, textAlign: "center" },
              content: [{ type: "paragraph" }],
            },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      isValid(
        doc({
          type: "blockquote",
          attrs: { textAlign: "center" },
          content: [{ type: "paragraph" }],
        }),
      ),
    ).toBe(false);
  });

  it("принимает старый документ: абзац без attrs, заголовок только с level", () => {
    expect(
      isValid(
        doc(
          { type: "heading", attrs: { level: 1 }, content: [text("Title")] },
          { type: "paragraph", content: [text("Body")] },
          { type: "paragraph" },
        ),
      ),
    ).toBe(true);
  });

  it("отклоняет у абзаца другой атрибут, кроме textAlign", () => {
    expect(isValid(doc({ type: "paragraph", attrs: { indent: 1 } }))).toBe(
      false,
    );
  });
});

describe("sanitizeDocumentContent: выделение и выравнивание", () => {
  it("хранит highlight с ключом палитры", () => {
    const result = sanitize(
      doc({
        type: "paragraph",
        content: [text("x", [{ type: "bold" }, highlight("green")])],
      }),
    );

    expect(result.content[0]).toEqual({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "x",
          marks: [
            { type: "bold" },
            { type: "highlight", attrs: { color: "green" } },
          ],
        },
      ],
    });
  });

  it.each(["center", "right"] as const)(
    "хранит textAlign %s у абзаца верхнего уровня, в пункте списка, в чек-листе и в цитате",
    (textAlign) => {
      const aligned = alignedParagraph(textAlign);
      const result = sanitize(
        doc(
          aligned,
          {
            type: "bulletList",
            content: [{ type: "listItem", content: [aligned] }],
          },
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: true },
                content: [aligned],
              },
            ],
          },
          { type: "blockquote", content: [aligned] },
        ),
      );
      const stored = {
        type: "paragraph",
        attrs: { textAlign },
        content: [{ type: "text", text: "x" }],
      };

      expect(result.content).toEqual([
        stored,
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [stored] }],
        },
        {
          type: "taskList",
          content: [
            { type: "taskItem", attrs: { checked: true }, content: [stored] },
          ],
        },
        { type: "blockquote", content: [stored] },
      ]);
    },
  );

  it("хранит textAlign у заголовка рядом с level", () => {
    expect(sanitize(doc(alignedHeading("right"))).content[0]).toEqual({
      type: "heading",
      attrs: { level: 2, textAlign: "right" },
      content: [{ type: "text", text: "x" }],
    });
  });

  // Выравнивание по умолчанию — это отсутствие ключа: документ без
  // выравнивания хранится байт в байт как до ADR-0009, сколько бы раз его ни
  // сохраняли (редактор пишет textAlign: null в каждый абзац).
  it.each(["left", null])(
    "textAlign %j не записывается ни у абзаца, ни у заголовка",
    (textAlign) => {
      expect(sanitize(doc(alignedParagraph(textAlign))).content[0]).toEqual({
        type: "paragraph",
        content: [{ type: "text", text: "x" }],
      });
      expect(sanitize(doc(alignedHeading(textAlign))).content[0]).toEqual({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "x" }],
      });
    },
  );
});
