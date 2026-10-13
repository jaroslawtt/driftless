import { describe, expect, it } from "vitest";
import { DocumentValidationRule } from "./libs/enums/enums";
import {
  getDocumentTitle,
  sanitizeDocumentContent,
} from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import {
  documentContentValidationSchema,
  documentCreateValidationSchema,
} from "./libs/validation-schemas/validation-schemas";

// Атрибуты ссылки в том виде, в каком их пишет editor.getJSON() у DocumentLink.
const editorLink = (href: null | string): Record<string, unknown> => {
  return {
    type: "link",
    attrs: {
      href,
      target: "_blank",
      rel: "noopener noreferrer nofollow",
      class: null,
      title: null,
    },
  };
};

const paragraph = (...content: unknown[]): Record<string, unknown> => {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
};

const text = (value: string, marks?: unknown[]): Record<string, unknown> => {
  return marks
    ? { type: "text", text: value, marks }
    : { type: "text", text: value };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

// Документ со всеми узлами и метками, которые включает редактор, — так, как
// его отдаёт editor.getJSON().
const EDITOR_DOCUMENT = doc(
  {
    type: "heading",
    attrs: { level: 1 },
    content: [text("Weekly plan")],
  },
  paragraph(
    text("bold ", [{ type: "bold" }]),
    text("italic ", [{ type: "italic" }]),
    text("under ", [{ type: "underline" }]),
    text("gone", [{ type: "strike" }]),
    { type: "hardBreak" },
    text("site", [editorLink("https://example.com/")]),
  ),
  { type: "heading", attrs: { level: 3 }, content: [text("Tasks")] },
  {
    type: "taskList",
    content: [
      {
        type: "taskItem",
        attrs: { checked: true },
        content: [paragraph(text("Done"))],
      },
    ],
  },
  {
    type: "bulletList",
    content: [
      {
        type: "listItem",
        content: [
          paragraph(text("Outer")),
          {
            type: "orderedList",
            attrs: { start: 1, type: null },
            content: [
              { type: "listItem", content: [paragraph(text("Inner"))] },
            ],
          },
        ],
      },
    ],
  },
  { type: "blockquote", content: [paragraph(text("Quote"))] },
  paragraph(),
);

// Вложенность bulletList → listItem → paragraph на заданное число уровней.
const nestedList = (levels: number): Record<string, unknown> => {
  let node: Record<string, unknown> = paragraph(text("deep"));

  for (let level = 0; level < levels; level += 1) {
    node = {
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph(text("x")), node] }],
    };
  }

  return doc(node);
};

describe("documentContentValidationSchema", () => {
  it("принимает документ со всеми узлами и метками редактора", () => {
    expect(
      documentContentValidationSchema.safeParse(EDITOR_DOCUMENT).success,
    ).toBe(true);
  });

  it.each([
    // Картинки и подстрочный индекс вне эпика rich-text (ADR-0009, решение 2).
    ["неизвестный узел", doc({ type: "image", attrs: { src: "x.png" } })],
    ["неизвестная метка", doc(paragraph(text("x", [{ type: "subscript" }])))],
    ["заголовок 4 уровня", doc({ type: "heading", attrs: { level: 4 } })],
    ["лишний атрибут узла", doc({ type: "paragraph", attrs: { indent: 1 } })],
    [
      "лишний атрибут ссылки",
      doc(
        paragraph(
          text("x", [
            { type: "link", attrs: { href: "https://a.b", onclick: "x" } },
          ]),
        ),
      ),
    ],
    ["лишний ключ узла", doc({ type: "paragraph", html: "<b>x</b>" })],
    ["пустой текст", doc(paragraph(text("")))],
    ["U+0000 в тексте", doc(paragraph(text("a\u0000b")))],
    ["одиночный суррогат в тексте", doc(paragraph(text("a\uD800b")))],
    ["корень не doc", paragraph(text("x"))],
    ["пустой doc", doc()],
    ["doc внутри doc", doc(doc(paragraph()))],
    [
      "пункт списка без абзаца в начале",
      doc({
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "blockquote", content: [paragraph()] }],
          },
        ],
      }),
    ],
    [
      "абзац прямо в списке",
      doc({ type: "bulletList", content: [paragraph(text("x"))] }),
    ],
    [
      "заголовок в пункте чек-листа",
      doc({
        type: "taskList",
        content: [
          {
            type: "taskItem",
            content: [{ type: "heading", attrs: { level: 1 } }],
          },
        ],
      }),
    ],
    ["строка вместо документа", "<p>hi</p>"],
  ])("отклоняет: %s", (_name, content) => {
    expect(documentContentValidationSchema.safeParse(content).success).toBe(
      false,
    );
  });

  it("принимает двадцать уровней вложенных списков", () => {
    expect(
      documentContentValidationSchema.safeParse(nestedList(20)).success,
    ).toBe(true);
  });

  it("отклоняет слишком глубокую вложенность, не переполняя стек", () => {
    const result = documentContentValidationSchema.safeParse(nestedList(5000));

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Content is nested too deeply",
    );
  });

  it("отклоняет содержимое больше 1 МБ", () => {
    const content = doc(paragraph(text("a".repeat(1_048_576))));
    const result = documentContentValidationSchema.safeParse(content);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Content is too large");
  });

  it("считает размер в байтах UTF-8, а не в символах", () => {
    // 400 000 «ж» — 800 000 байт: вместе с JSON-обвязкой меньше 1 МБ.
    const fits = doc(paragraph(text("ж".repeat(400_000))));
    // 600 000 «ж» — 1 200 000 байт при 600 000 символов.
    const tooLarge = doc(paragraph(text("ж".repeat(600_000))));

    expect(documentContentValidationSchema.safeParse(fits).success).toBe(true);
    expect(documentContentValidationSchema.safeParse(tooLarge).success).toBe(
      false,
    );
  });
});

describe("documentCreateValidationSchema", () => {
  const { STATE_MAX_LENGTH } = DocumentValidationRule;

  it.each([
    ["пустой Y.Doc", "AAA="],
    ["без дополнения", "AQID"],
    ["ровно на пределе длины", "A".repeat(STATE_MAX_LENGTH)],
  ])("принимает base64 state: %s", (_name, state) => {
    expect(documentCreateValidationSchema.safeParse({ state }).success).toBe(
      true,
    );
  });

  it("принимает draftId черновика (UUID) рядом со state", () => {
    expect(
      documentCreateValidationSchema.safeParse({
        state: "AAA=",
        draftId: "0b5c3f7e-8d1a-4c2b-9e6f-1a2b3c4d5e6f",
      }).success,
    ).toBe(true);
  });

  it.each([
    ["пустая строка", { state: "" }],
    ["не base64", { state: "not base64!" }],
    ["неполная группа", { state: "AAA" }],
    ["base64url", { state: "-_-_" }],
    ["длиннее предела", { state: "A".repeat(STATE_MAX_LENGTH + 4) }],
    ["без state", {}],
    ["state не строка", { state: 1 }],
    ["content вместо state", { title: "", content: EDITOR_DOCUMENT }],
    ["лишнее поле", { state: "AAA=", title: "x" }],
    ["draftId не UUID", { state: "AAA=", draftId: "draft-1" }],
    ["draftId пустой", { state: "AAA=", draftId: "" }],
    ["draftId null", { state: "AAA=", draftId: null }],
  ])("отклоняет: %s", (_name, payload) => {
    expect(documentCreateValidationSchema.safeParse(payload).success).toBe(
      false,
    );
  });
});

const sanitize = (content: unknown): DocumentContent => {
  return sanitizeDocumentContent(
    documentContentValidationSchema.parse(content),
  );
};

// Атрибуты всех меток ссылки, где бы они ни стояли.
const linkMarksOf = (value: unknown): unknown[] => {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  const own =
    "type" in value && value.type === "link" && "attrs" in value
      ? [value.attrs]
      : [];

  return [...own, ...Object.values(value).flatMap(linkMarksOf)];
};

describe("sanitizeDocumentContent", () => {
  it.each([
    "javascript:alert(1)",
    "java\tscript:alert(1)",
    "java\tscript:80/alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "",
  ])("удаляет метку ссылки с href %j и оставляет текст", (href) => {
    const result = sanitize(
      doc(paragraph(text("click", [{ type: "bold" }, editorLink(href)]))),
    );

    expect(result).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "click", marks: [{ type: "bold" }] }],
        },
      ],
    });
  });

  it("удаляет ключ marks, когда меток не осталось", () => {
    const result = sanitize(
      doc(paragraph(text("click", [editorLink("javascript:alert(1)")]))),
    );

    expect(result.content[0]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "click" }],
    });
  });

  it("удаляет ссылку без href", () => {
    expect(
      linkMarksOf(sanitize(doc(paragraph(text("x", [editorLink(null)]))))),
    ).toEqual([]);
  });

  it("оставляет от ссылки только нормализованный href", () => {
    const result = sanitize(
      doc(
        paragraph(
          text("x", [
            {
              type: "link",
              attrs: {
                href: " HTTPS://Example.com/Docs ",
                target: "_self",
                rel: "opener",
                class: "fixed inset-0",
                title: "hidden",
              },
            },
          ]),
        ),
      ),
    );

    expect(linkMarksOf(result)).toEqual([{ href: "https://example.com/Docs" }]);
    expect(JSON.stringify(result)).not.toMatch(/target|rel|class|title/);
  });

  it("проверяет ссылки на любой глубине и на переносе строки", () => {
    const result = sanitize(
      doc({
        type: "blockquote",
        content: [
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  paragraph(text("a", [editorLink("javascript:alert(1)")]), {
                    type: "hardBreak",
                    marks: [editorLink("data:text/html,x")],
                  }),
                ],
              },
            ],
          },
        ],
      }),
    );

    expect(linkMarksOf(result)).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/script|data:/);
  });

  it("дописывает атрибуты по умолчанию", () => {
    const result = sanitize(
      doc(
        { type: "heading", content: [text("T")] },
        {
          type: "orderedList",
          content: [{ type: "listItem", content: [paragraph()] }],
        },
        {
          type: "taskList",
          content: [{ type: "taskItem", content: [paragraph()] }],
        },
      ),
    );

    expect(result.content).toEqual([
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "T" }],
      },
      {
        type: "orderedList",
        attrs: { start: 1, type: null },
        content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [{ type: "paragraph" }],
          },
        ],
      },
    ]);
  });

  it("сохранённое содержимое проходит повторно без изменений", () => {
    const once = sanitize(EDITOR_DOCUMENT);

    expect(sanitize(once)).toEqual(once);
  });

  it("документ редактора без опасных ссылок меняется только в атрибутах ссылки", () => {
    const stored = sanitize(EDITOR_DOCUMENT);
    // Ссылка сравнивается отдельно, остальное — с исходным JSON без неё.
    const withoutLinks = (value: unknown): unknown => {
      return JSON.parse(
        JSON.stringify(value, (key, item: unknown) =>
          key === "marks" ? undefined : item,
        ),
      );
    };

    expect(withoutLinks(stored)).toEqual(withoutLinks(EDITOR_DOCUMENT));
    expect(stored.content[1]).toEqual({
      type: "paragraph",
      content: [
        { type: "text", text: "bold ", marks: [{ type: "bold" }] },
        { type: "text", text: "italic ", marks: [{ type: "italic" }] },
        { type: "text", text: "under ", marks: [{ type: "underline" }] },
        { type: "text", text: "gone", marks: [{ type: "strike" }] },
        { type: "hardBreak" },
        {
          type: "text",
          text: "site",
          marks: [{ type: "link", attrs: { href: "https://example.com/" } }],
        },
      ],
    });
  });
});

describe("getDocumentTitle", () => {
  const titled = (...blocks: unknown[]): DocumentContent =>
    sanitize(doc(...blocks));

  it("берёт текст первого заголовка", () => {
    const content = titled(
      paragraph(text("intro")),
      {
        type: "heading",
        attrs: { level: 2 },
        content: [text("First "), text("title", [{ type: "bold" }])],
      },
      { type: "heading", attrs: { level: 1 }, content: [text("Second")] },
    );

    expect(getDocumentTitle({ content, fallback: "Body" })).toBe("First title");
  });

  it("находит заголовок внутри цитаты и списка", () => {
    const content = titled({
      type: "blockquote",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                paragraph(),
                {
                  type: "heading",
                  attrs: { level: 3 },
                  content: [text("Nested")],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(getDocumentTitle({ content, fallback: "" })).toBe("Nested");
  });

  it("сводит пробелы, переносы и управляющие символы к одному пробелу", () => {
    const content = titled({
      type: "heading",
      attrs: { level: 1 },
      content: [
        text("  Weekly\t\u0001plan"),
        { type: "hardBreak" },
        text("  2026 "),
      ],
    });

    expect(getDocumentTitle({ content, fallback: "" })).toBe(
      "Weekly plan 2026",
    );
  });

  it("без заголовка берёт title запроса", () => {
    expect(
      getDocumentTitle({
        content: titled(paragraph(text("x"))),
        fallback: "  From body ",
      }),
    ).toBe("From body");
  });

  it("пустой заголовок не считается: берёт title запроса", () => {
    expect(
      getDocumentTitle({
        content: titled({ type: "heading", attrs: { level: 1 } }),
        fallback: "Body",
      }),
    ).toBe("Body");
  });

  it("без заголовка и title — Untitled", () => {
    expect(
      getDocumentTitle({ content: titled(paragraph()), fallback: " \n " }),
    ).toBe("Untitled");
  });

  it("обрезает до 200 символов, не разрывая суррогатную пару", () => {
    const content = titled({
      type: "heading",
      attrs: { level: 1 },
      content: [text("😀".repeat(250))],
    });
    const title = getDocumentTitle({ content, fallback: "" });

    expect(Array.from(title)).toHaveLength(200);
    expect(title.isWellFormed()).toBe(true);
  });

  it("заголовок из одних невидимых символов даёт Untitled", () => {
    const content = titled({
      type: "heading",
      attrs: { level: 1 },
      content: [text("​﻿‍⁠")],
    });

    expect(getDocumentTitle({ content, fallback: "​" })).toBe("Untitled");
  });
});

describe("правки ревью PR #16", () => {
  it("оставляет по одной метке каждого типа — первую уцелевшую", () => {
    const result = sanitize(
      doc(
        paragraph(
          text("x", [
            { type: "bold" },
            { type: "bold" },
            editorLink("javascript:alert(1)"),
            editorLink("https://a.example/"),
            editorLink("https://b.example/"),
          ]),
        ),
      ),
    );

    expect(result.content[0]).toEqual({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "x",
          marks: [
            { type: "bold" },
            { type: "link", attrs: { href: "https://a.example/" } },
          ],
        },
      ],
    });
  });

  it.each([
    [null, 1],
    [-3, 1],
    [0, 1],
    [5, 5],
  ])("orderedList со start %j хранится со start %j", (start, stored) => {
    const content = doc({
      type: "orderedList",
      attrs: { start, type: null },
      content: [{ type: "listItem", content: [paragraph()] }],
    });

    expect(documentContentValidationSchema.safeParse(content).success).toBe(
      true,
    );
    expect(sanitize(content).content[0]).toMatchObject({
      attrs: { start: stored, type: null },
    });
  });
});
