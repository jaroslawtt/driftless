import { describe, expect, it } from "vitest";
import { CODE_BLOCK_LANGUAGES } from "./libs/constants/constants";
import { DocumentMarkType, DocumentNodeType } from "./libs/enums/enums";
import {
  getDocumentExcerpt,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import { documentContentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Код в строке и блок кода (ADR-0009, решения 1, 3, 5 и 8): схема,
// пересборка перед записью, название и excerpt.

const text = (
  value: string,
  marks?: Record<string, unknown>[],
): Record<string, unknown> => {
  return marks === undefined
    ? { type: "text", text: value }
    : { type: "text", text: value, marks };
};

const paragraph = (...content: unknown[]): Record<string, unknown> => {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
};

const heading = (value: string): Record<string, unknown> => {
  return { type: "heading", attrs: { level: 1 }, content: [text(value)] };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

const codeBlock = (
  attrs: Record<string, unknown> | undefined,
  ...content: unknown[]
): Record<string, unknown> => {
  return {
    type: "codeBlock",
    ...(attrs === undefined ? {} : { attrs }),
    ...(content.length > 0 ? { content } : {}),
  };
};

const CODE = { type: "code" };

const isAccepted = (content: unknown): boolean => {
  return documentContentValidationSchema.safeParse(content).success;
};

const sanitize = (content: unknown): DocumentContent => {
  return sanitizeDocumentContent(
    documentContentValidationSchema.parse(content),
  );
};

describe("код: схема содержимого", () => {
  it("DocumentNodeType и DocumentMarkType знают блок кода и код в строке, языки — из ADR-0009", () => {
    expect(DocumentNodeType.CODE_BLOCK).toBe("codeBlock");
    expect(DocumentMarkType.CODE).toBe("code");
    expect(CODE_BLOCK_LANGUAGES).toEqual([
      "plaintext",
      "bash",
      "css",
      "diff",
      "go",
      "html",
      "java",
      "javascript",
      "json",
      "markdown",
      "python",
      "rust",
      "sql",
      "typescript",
      "yaml",
    ]);
  });

  it.each([...CODE_BLOCK_LANGUAGES, null])(
    "принимает блок кода с языком %s",
    (language) => {
      expect(
        isAccepted(doc(codeBlock({ language }, text("const a = 1;")))),
      ).toBe(true);
    },
  );

  it("принимает пустой блок кода, блок без attrs и блок в цитате и в пункте списка", () => {
    expect(
      isAccepted(
        doc(
          codeBlock({ language: "plaintext" }),
          codeBlock(undefined, text("x")),
          codeBlock({}, text("x")),
          {
            type: "blockquote",
            content: [codeBlock({ language: "bash" }, text("ls -la"))],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [paragraph(), codeBlock({ language: "go" })],
              },
            ],
          },
        ),
      ),
    ).toBe(true);
  });

  it("принимает текст блока кода с переносами, табуляцией и пробелами по краям", () => {
    expect(
      isAccepted(
        doc(codeBlock({ language: "python" }, text("  if x:\n\treturn 1\n\n"))),
      ),
    ).toBe(true);
  });

  it("принимает код в строке, рядом с другими метками тоже", () => {
    expect(
      isAccepted(
        doc(
          paragraph(
            text("run "),
            text("pnpm test", [CODE]),
            text(" now", [{ type: "bold" }]),
          ),
          paragraph(
            text("x", [
              CODE,
              { type: "highlight", attrs: { color: "green" } },
              {
                type: "link",
                attrs: {
                  href: "https://example.com",
                  target: "_blank",
                  rel: null,
                  class: null,
                  title: null,
                },
              },
            ]),
          ),
        ),
      ),
    ).toBe(true);
  });

  it.each([
    ["язык вне списка", doc(codeBlock({ language: "cobol" }, text("x")))],
    ["язык в другом регистре", doc(codeBlock({ language: "TypeScript" }))],
    ["язык — не строка", doc(codeBlock({ language: 1 }))],
    ["лишний атрибут блока кода", doc(codeBlock({ language: "go", x: 1 }))],
    [
      "метка внутри блока кода",
      doc(codeBlock({ language: "go" }, text("x", [{ type: "bold" }]))),
    ],
    ["код в строке внутри блока кода", doc(codeBlock({}, text("x", [CODE])))],
    [
      "пустой список меток внутри блока кода",
      doc(codeBlock({}, { type: "text", text: "x", marks: [] })),
    ],
    [
      "перенос строки (hardBreak) внутри блока кода",
      doc(codeBlock({}, text("a"), { type: "hardBreak" }, text("b"))),
    ],
    ["абзац внутри блока кода", doc(codeBlock({}, paragraph(text("x"))))],
    ["пустой текст в блоке кода", doc(codeBlock({}, text("")))],
    ["U+0000 в блоке кода", doc(codeBlock({}, text("a\u0000b")))],
    [
      "блок кода внутри callout",
      doc({
        type: "callout",
        attrs: { variant: "info" },
        content: [paragraph(), codeBlock({ language: "go" })],
      }),
    ],
    [
      "блок кода в пункте чек-листа",
      doc({
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [codeBlock({ language: "go" })],
          },
        ],
      }),
    ],
    [
      "код в строке с attrs",
      doc(paragraph(text("x", [{ type: "code", attrs: {} }]))),
    ],
    ["лишний ключ блока кода", doc({ ...codeBlock({}), html: "<b>" })],
  ])("отклоняет: %s", (_name, content) => {
    expect(isAccepted(content)).toBe(false);
  });
});

describe("код: sanitizeDocumentContent", () => {
  it("пишет language: plaintext вместо null и вместо отсутствующего", () => {
    expect(
      sanitize(
        doc(
          codeBlock({ language: null }, text("a")),
          codeBlock(undefined, text("b")),
          codeBlock({}),
          codeBlock({ language: "rust" }, text("fn main() {}")),
        ),
      ),
    ).toEqual(
      doc(
        codeBlock({ language: "plaintext" }, text("a")),
        codeBlock({ language: "plaintext" }, text("b")),
        codeBlock({ language: "plaintext" }),
        codeBlock({ language: "rust" }, text("fn main() {}")),
      ),
    );
  });

  // Блок кода — не абзац: его текст хранится байт в байт, без обрезки
  // пробелов, переносов и табуляции.
  it("оставляет текст блока кода как есть", () => {
    const source = "\n  def f():\n\treturn  1  \n\n";

    expect(
      sanitize(doc(codeBlock({ language: "python" }, text(source)))),
    ).toEqual(doc(codeBlock({ language: "python" }, text(source))));
  });

  // ProseMirror не держит на тексте код в строке вместе с другой меткой
  // (у code excludes: "_"), и такой документ редактор бы не открыл.
  it("у текста с кодом в строке оставляет только метку code", () => {
    expect(
      sanitize(
        doc(
          paragraph(
            text("x", [
              { type: "bold" },
              CODE,
              { type: "highlight", attrs: { color: "green" } },
            ]),
            text("y", [{ type: "bold" }]),
            { type: "hardBreak", marks: [{ type: "italic" }, CODE] },
          ),
        ),
      ),
    ).toEqual(
      doc(
        paragraph(text("x", [CODE]), text("y", [{ type: "bold" }]), {
          type: "hardBreak",
          marks: [CODE],
        }),
      ),
    );
  });
});

describe("код: название и excerpt", () => {
  it("excerpt пропускает блок кода целиком, текст с кодом в строке входит без обратных кавычек", () => {
    const content = sanitize(
      doc(
        heading("Title"),
        paragraph(text("Run "), text("pnpm test", [CODE]), text(" first.")),
        codeBlock({ language: "bash" }, text("pnpm install\npnpm test")),
        {
          type: "blockquote",
          content: [codeBlock({ language: "go" }, text("go run ."))],
        },
        paragraph(text("Done.")),
      ),
    );

    expect(getDocumentExcerpt(content)).toBe("Run pnpm test first. Done.");
  });

  it("строка кода, похожая на заголовок, названием не становится", () => {
    const content = sanitize(
      doc(
        codeBlock({ language: "markdown" }, text("# Not a title")),
        heading("Real title"),
      ),
    );

    expect(getDocumentTitle({ content, fallback: "" })).toBe("Real title");
  });
});
