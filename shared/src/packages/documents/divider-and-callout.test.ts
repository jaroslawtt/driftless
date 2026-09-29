import { describe, expect, it } from "vitest";
import { CALLOUT_VARIANTS } from "./libs/constants/constants";
import { DocumentNodeType } from "./libs/enums/enums";
import {
  getDocumentTitle,
  sanitizeDocumentContent,
} from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import { documentContentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Разделитель и callout (ADR-0009, решения 1, 3 и 8): схема, пересборка
// перед записью и название документа.

const text = (value: string): Record<string, unknown> => {
  return { type: "text", text: value };
};

const paragraph = (...content: unknown[]): Record<string, unknown> => {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

const callout = (
  attrs: Record<string, unknown> | undefined,
  ...content: unknown[]
): Record<string, unknown> => {
  return attrs === undefined
    ? { type: "callout", content }
    : { type: "callout", attrs, content };
};

const bulletList = (...items: string[]): Record<string, unknown> => {
  return {
    type: "bulletList",
    content: items.map((item) => ({
      type: "listItem",
      content: [paragraph(text(item))],
    })),
  };
};

const isAccepted = (content: unknown): boolean => {
  return documentContentValidationSchema.safeParse(content).success;
};

const sanitize = (content: unknown): DocumentContent => {
  return sanitizeDocumentContent(
    documentContentValidationSchema.parse(content),
  );
};

describe("разделитель и callout: схема содержимого", () => {
  it("DocumentNodeType знает оба узла, варианты callout — info и warning", () => {
    expect(DocumentNodeType.HORIZONTAL_RULE).toBe("horizontalRule");
    expect(DocumentNodeType.CALLOUT).toBe("callout");
    expect(CALLOUT_VARIANTS).toEqual(["info", "warning"]);
  });

  it("принимает разделитель и callout обоих вариантов, в том числе в цитате и списке", () => {
    expect(
      isAccepted(
        doc(
          paragraph(text("Intro")),
          { type: "horizontalRule" },
          callout({ variant: "info" }, paragraph(text("Note"))),
          callout(
            { variant: "warning" },
            paragraph(text("Careful")),
            paragraph(),
            bulletList("one"),
            {
              type: "orderedList",
              attrs: { start: 1, type: null },
              content: [
                { type: "listItem", content: [paragraph(text("two"))] },
              ],
            },
            {
              type: "taskList",
              content: [
                {
                  type: "taskItem",
                  attrs: { checked: true },
                  content: [paragraph(text("three"))],
                },
              ],
            },
          ),
          {
            type: "blockquote",
            content: [
              callout({ variant: "info" }, paragraph()),
              { type: "horizontalRule" },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  paragraph(),
                  callout({ variant: "warning" }, paragraph()),
                ],
              },
            ],
          },
        ),
      ),
    ).toBe(true);
  });

  it("принимает callout без attrs и без variant: вариант по умолчанию", () => {
    expect(isAccepted(doc(callout(undefined, paragraph())))).toBe(true);
    expect(isAccepted(doc(callout({}, paragraph())))).toBe(true);
  });

  it.each([
    [
      "неизвестный variant",
      doc(callout({ variant: "danger" }, paragraph(text("x")))),
    ],
    ["variant null", doc(callout({ variant: null }, paragraph()))],
    [
      "лишний атрибут callout",
      doc(callout({ variant: "info", color: "red" }, paragraph())),
    ],
    ["callout без содержимого", doc(callout({ variant: "info" }))],
    [
      "callout, где первым идёт не абзац",
      doc(callout({ variant: "info" }, bulletList("x"), paragraph())),
    ],
    [
      "заголовок внутри callout",
      doc(
        callout({ variant: "info" }, paragraph(), {
          type: "heading",
          attrs: { level: 2 },
          content: [text("H")],
        }),
      ),
    ],
    [
      "цитата внутри callout",
      doc(
        callout({ variant: "info" }, paragraph(), {
          type: "blockquote",
          content: [paragraph()],
        }),
      ),
    ],
    [
      "callout внутри callout",
      doc(
        callout(
          { variant: "info" },
          paragraph(),
          callout({ variant: "info" }, paragraph()),
        ),
      ),
    ],
    [
      "разделитель внутри callout",
      doc(
        callout({ variant: "info" }, paragraph(), { type: "horizontalRule" }),
      ),
    ],
    [
      "таблица внутри callout",
      doc(
        callout({ variant: "info" }, paragraph(), {
          type: "table",
          content: [],
        }),
      ),
    ],
    ["разделитель с attrs", doc({ type: "horizontalRule", attrs: {} })],
    [
      "разделитель с содержимым",
      doc({ type: "horizontalRule", content: [text("x")] }),
    ],
    ["лишний ключ callout", doc({ ...callout({}, paragraph()), html: "<b>" })],
  ])("отклоняет: %s", (_name, content) => {
    expect(isAccepted(content)).toBe(false);
  });
});

describe("разделитель и callout: sanitizeDocumentContent", () => {
  it("пишет variant: info, когда его нет; разделитель — как есть", () => {
    expect(
      sanitize(
        doc(
          callout(undefined, paragraph(text("a"))),
          callout({}, paragraph()),
          { type: "horizontalRule" },
          callout({ variant: "warning" }, paragraph(), bulletList("b")),
        ),
      ).content,
    ).toEqual([
      {
        type: "callout",
        attrs: { variant: "info" },
        content: [
          { type: "paragraph", content: [{ type: "text", text: "a" }] },
        ],
      },
      {
        type: "callout",
        attrs: { variant: "info" },
        content: [{ type: "paragraph" }],
      },
      { type: "horizontalRule" },
      {
        type: "callout",
        attrs: { variant: "warning" },
        content: [
          { type: "paragraph" },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "b" }] },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it("сохранённое содержимое проходит повторно без изменений", () => {
    const once = sanitize(
      doc(
        { type: "horizontalRule" },
        callout({ variant: "warning" }, paragraph(text("x"))),
      ),
    );

    expect(isAccepted(once)).toBe(true);
    expect(sanitize(once)).toEqual(once);
  });
});

describe("разделитель и callout: getDocumentTitle", () => {
  it("разделитель и callout заголовка не дают: берётся следующий заголовок", () => {
    const content = sanitize(
      doc(
        { type: "horizontalRule" },
        callout({ variant: "info" }, paragraph(text("Not a title"))),
        { type: "heading", attrs: { level: 2 }, content: [text("Title")] },
      ),
    );

    expect(getDocumentTitle({ content, fallback: "" })).toBe("Title");
  });

  // Сам callout заголовка не держит, но пункт списка в нём держит любой блок
  // (ProseMirror: "paragraph block*"), и такой заголовок ищется, как в цитате.
  it("заголовок в списке внутри callout находится", () => {
    const content = sanitize(
      doc(
        callout({ variant: "info" }, paragraph(text("Note")), {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                paragraph(),
                {
                  type: "heading",
                  attrs: { level: 2 },
                  content: [text("Deep")],
                },
              ],
            },
          ],
        }),
      ),
    );

    expect(getDocumentTitle({ content, fallback: "" })).toBe("Deep");
  });

  it("заголовок в пункте чек-листа не бывает, в пункте нумерованного списка находится", () => {
    const content = sanitize(
      doc(
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [paragraph(text("Task"))],
            },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [
            {
              type: "listItem",
              content: [
                paragraph(),
                {
                  type: "heading",
                  attrs: { level: 3 },
                  content: [text("In list")],
                },
              ],
            },
          ],
        },
      ),
    );

    expect(getDocumentTitle({ content, fallback: "" })).toBe("In list");
  });
});
