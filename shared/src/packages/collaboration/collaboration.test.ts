import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  DocumentMarkType,
  DocumentNodeType,
  documentContentValidationSchema,
  sanitizeDocumentContent,
} from "../documents/documents";
import { COLLABORATION_FRAGMENT_NAME } from "./libs/constants/constants";
import {
  decodeCollaborationState,
  documentContentToYXmlFragment,
  encodeCollaborationState,
  getDocumentSchemaVersion,
  yXmlFragmentToDocumentContent,
} from "./libs/helpers/helpers";

// Совместная правка (ADR-0010, решения 6 и 9): JSON документа в Y.XmlFragment
// и обратно без схемы ProseMirror, в формате y-tiptap, и версия схемы.
// Совпадение формата с самим y-tiptap и настоящим редактором проверяет
// frontend (document-yjs-format.test.ts).

const text = (value: string, marks?: unknown[]): Record<string, unknown> => {
  return marks
    ? { type: "text", text: value, marks }
    : { type: "text", text: value };
};

const paragraph = (...content: unknown[]): Record<string, unknown> => {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
};

// Все блоки и метки, что умеет редактор (тот же набор, что в
// document-schema-sync.test.ts), в том виде, в каком их хранит backend
// после sanitizeDocumentContent.
const EVERY_BLOCK_AND_MARK = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [text("Title")] },
    { type: "heading", attrs: { level: 2 }, content: [text("Section")] },
    { type: "heading", attrs: { level: 3 }, content: [text("Subsection")] },
    {
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [text("Centered")],
    },
    {
      type: "heading",
      attrs: { level: 2, textAlign: "center" },
      content: [text("Centered section")],
    },
    paragraph(
      text("bold", [{ type: "bold" }]),
      text(" "),
      text("italic", [{ type: "italic" }]),
      text(" "),
      text("strike", [{ type: "strike" }]),
      text(" "),
      text("underline", [{ type: "underline" }]),
      { type: "hardBreak" },
      text("link", [{ type: "link", attrs: { href: "https://example.com/" } }]),
      text("highlight", [{ type: "highlight", attrs: { color: "green" } }]),
      text(" "),
      text("code", [{ type: "code" }]),
    ),
    {
      type: "codeBlock",
      attrs: { language: "typescript" },
      content: [text("const a = 1;\n  return a;\n")],
    },
    { type: "blockquote", content: [paragraph(text("Quote"))] },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            paragraph(text("Bullet")),
            {
              type: "bulletList",
              content: [
                { type: "listItem", content: [paragraph(text("Nested"))] },
              ],
            },
          ],
        },
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 3, type: "a" },
      content: [{ type: "listItem", content: [paragraph(text("Third"))] }],
    },
    {
      type: "orderedList",
      attrs: { start: 1, type: null },
      content: [{ type: "listItem", content: [paragraph(text("Plain"))] }],
    },
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: true },
          content: [paragraph(text("Done"))],
        },
        {
          type: "taskItem",
          attrs: { checked: false },
          content: [paragraph(text("To do"))],
        },
      ],
    },
    { type: "horizontalRule" },
    {
      type: "image",
      attrs: { attachmentId: "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10", alt: "" },
    },
    {
      type: "file",
      attrs: {
        attachmentId: "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21",
        name: "report.pdf",
        size: 2048,
      },
    },
    {
      type: "callout",
      attrs: { variant: "info" },
      content: [
        paragraph(text("Info")),
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph(text("In a callout"))] },
          ],
        },
      ],
    },
    {
      type: "callout",
      attrs: { variant: "warning" },
      content: [paragraph(text("Warning"))],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableHeader",
              attrs: { colspan: 1, rowspan: 1, colwidth: [120] },
              content: [paragraph(text("Name"))],
            },
            {
              type: "tableHeader",
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph(text("Role"))],
            },
          ],
        },
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 2, rowspan: 1, colwidth: [120, 0] },
              content: [
                {
                  type: "paragraph",
                  attrs: { textAlign: "right" },
                  content: [
                    text("Merged", [
                      { type: "highlight", attrs: { color: "blue" } },
                    ]),
                    text(" "),
                    text("cell", [{ type: "bold" }]),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    paragraph(),
  ],
};

const toFragment = (content: unknown): Y.XmlFragment => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(content),
    fragment,
  );

  return fragment;
};

// The types of every node and mark in a JSON document.
const collectTypes = (
  value: unknown,
  types = { marks: new Set<string>(), nodes: new Set<string>() },
): { marks: Set<string>; nodes: Set<string> } => {
  if (typeof value !== "object" || value === null) {
    return types;
  }

  const node = value as {
    content?: unknown[];
    marks?: { type: string }[];
    type?: string;
  };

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

describe("JSON документа в Y.XmlFragment и обратно", () => {
  it("документ со всеми блоками и метками возвращается тем же", () => {
    const types = collectTypes(EVERY_BLOCK_AND_MARK);

    // Документ и правда содержит всё, что разрешено.
    expect([...types.nodes].sort()).toEqual(
      Object.values(DocumentNodeType).sort(),
    );
    expect([...types.marks].sort()).toEqual(
      Object.values(DocumentMarkType).sort(),
    );

    const result = yXmlFragmentToDocumentContent(
      toFragment(EVERY_BLOCK_AND_MARK),
    );
    const parsed = documentContentValidationSchema.safeParse(result);

    expect(parsed.error?.issues).toBeUndefined();
    expect(parsed.success).toBe(true);
    // Атрибуты со значением null в Y.Doc не пишутся (как в y-tiptap), а
    // sanitizeDocumentContent возвращает их значения по умолчанию.
    expect(
      sanitizeDocumentContent(documentContentValidationSchema.parse(result)),
    ).toEqual(EVERY_BLOCK_AND_MARK);
  });

  it("без атрибутов null JSON возвращается как есть, до sanitize", () => {
    const content = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [text("Plan")] },
        paragraph(text("a", [{ type: "bold" }, { type: "italic" }]), text("b")),
        paragraph(),
      ],
    };

    expect(yXmlFragmentToDocumentContent(toFragment(content))).toEqual(content);
  });

  it("соседние тексты — один Y.XmlText, блоки — Y.XmlElement с атрибутами без null", () => {
    const fragment = toFragment(EVERY_BLOCK_AND_MARK);
    const [title] = fragment.toArray();
    const orderedList = fragment
      .toArray()
      .find(
        (child) =>
          child instanceof Y.XmlElement && child.nodeName === "orderedList",
      );

    expect(title).toBeInstanceOf(Y.XmlElement);
    expect((title as Y.XmlElement).getAttributes()).toEqual({ level: 1 });
    expect((title as Y.XmlElement).toArray()).toHaveLength(1);
    expect((title as Y.XmlElement).toArray()[0]).toBeInstanceOf(Y.XmlText);
    expect((orderedList as Y.XmlElement).getAttributes()).toEqual({
      start: 3,
      type: "a",
    });
  });

  it("метка без атрибутов выходит без attrs, ссылка — со всеми пятью", () => {
    // Так пишет y-tiptap: { [метка]: mark.attrs }, у bold это {}, у ссылки
    // все пять атрибутов Tiptap.
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
    const element = new Y.XmlElement("paragraph");
    const run = new Y.XmlText();
    const link = {
      href: "https://example.com",
      target: "_blank",
      rel: "noopener noreferrer nofollow",
      class: null,
      title: null,
    };

    run.applyDelta([
      { insert: "bold", attributes: { bold: {} } },
      { insert: "link", attributes: { link } },
    ]);
    element.insert(0, [run]);
    fragment.insert(0, [element]);

    const result = yXmlFragmentToDocumentContent(fragment);

    expect(result).toEqual({
      type: "doc",
      content: [
        paragraph(
          text("bold", [{ type: "bold" }]),
          text("link", [{ type: "link", attrs: link }]),
        ),
      ],
    });
    expect(documentContentValidationSchema.safeParse(result).success).toBe(
      true,
    );
  });

  it("имя метки с хешем y-tiptap читается без хеша", () => {
    const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);
    const element = new Y.XmlElement("paragraph");
    const run = new Y.XmlText();

    run.applyDelta([{ insert: "x", attributes: { "bold--AbCd12+/": {} } }]);
    element.insert(0, [run]);
    fragment.insert(0, [element]);

    expect(yXmlFragmentToDocumentContent(fragment)).toEqual({
      type: "doc",
      content: [paragraph(text("x", [{ type: "bold" }]))],
    });
  });

  it("то, чего редактор не пишет, схема отвергает", () => {
    const build = (fill: (fragment: Y.XmlFragment) => void): unknown => {
      const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

      fill(fragment);

      return yXmlFragmentToDocumentContent(fragment);
    };
    const script = build((fragment) => {
      fragment.insert(0, [new Y.XmlElement("script")]);
    });
    const embed = build((fragment) => {
      const element = new Y.XmlElement("paragraph");
      const run = new Y.XmlText();

      element.insert(0, [run]);
      fragment.insert(0, [element]);
      run.insertEmbed(0, { image: "x" });
    });
    const hook = build((fragment) => {
      // Типы Yjs не дают вставить Y.XmlHook во фрагмент, сам Yjs — даёт,
      // а клиент может прислать любой тип.
      fragment.insert(0, [new Y.XmlHook("paragraph") as unknown as Y.XmlText]);
    });
    const blockText = build((fragment) => {
      fragment.insert(0, [new Y.XmlText("loose text")]);
    });
    const markValue = build((fragment) => {
      const element = new Y.XmlElement("paragraph");
      const run = new Y.XmlText();

      run.applyDelta([{ insert: "x", attributes: { bold: true } }]);
      element.insert(0, [run]);
      fragment.insert(0, [element]);
    });
    const empty = build(() => {});

    for (const result of [script, embed, hook, blockText, markValue, empty]) {
      expect(documentContentValidationSchema.safeParse(result).success).toBe(
        false,
      );
    }
  });
});

describe("getDocumentSchemaVersion", () => {
  const types = {
    markTypes: Object.values(DocumentMarkType),
    nodeTypes: Object.values(DocumentNodeType),
  };

  it("считается по спискам shared и не зависит от их порядка", () => {
    expect(getDocumentSchemaVersion()).toBe(getDocumentSchemaVersion(types));
    expect(
      getDocumentSchemaVersion({
        markTypes: [...types.markTypes].reverse(),
        nodeTypes: [...types.nodeTypes].reverse(),
      }),
    ).toBe(getDocumentSchemaVersion());
    expect(getDocumentSchemaVersion()).toMatch(/^[0-9a-f]{8}$/);
  });

  it("меняется, если добавить тип узла или метки", () => {
    const version = getDocumentSchemaVersion();

    expect(
      getDocumentSchemaVersion({
        ...types,
        nodeTypes: [...types.nodeTypes, "image"],
      }),
    ).not.toBe(version);
    expect(
      getDocumentSchemaVersion({
        ...types,
        markTypes: [...types.markTypes, "subscript"],
      }),
    ).not.toBe(version);
    // Тип, перенесённый из узлов в метки, — другая схема.
    expect(
      getDocumentSchemaVersion({
        markTypes: [...types.markTypes, "callout"],
        nodeTypes: types.nodeTypes.filter((type) => type !== "callout"),
      }),
    ).not.toBe(version);
  });
});

describe("encodeCollaborationState и decodeCollaborationState", () => {
  it("состояние Y.Doc переживает base64 туда и обратно и даёт тот же текст", () => {
    const doc = new Y.Doc();

    documentContentToYXmlFragment(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Привет, мир" }],
          },
        ],
      },
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );

    const state = Y.encodeStateAsUpdate(doc);
    const encoded = encodeCollaborationState(state);
    const copy = new Y.Doc();

    expect(encoded).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(decodeCollaborationState(encoded)).toEqual(state);

    Y.applyUpdate(copy, decodeCollaborationState(encoded));

    expect(
      yXmlFragmentToDocumentContent(
        copy.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      ),
    ).toEqual(
      yXmlFragmentToDocumentContent(
        doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      ),
    );
  });

  it("большое состояние (больше одного куска String.fromCharCode) и все 256 значений байта", () => {
    const state = new Uint8Array(100_000).map((_value, index) => index % 256);

    expect(decodeCollaborationState(encodeCollaborationState(state))).toEqual(
      state,
    );
    expect(encodeCollaborationState(new Uint8Array([0, 0]))).toBe("AAA=");
  });
});
