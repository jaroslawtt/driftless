import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  ACCEPTED_PREVIOUS_SCHEMA_VERSIONS,
  checkYjsDocument,
  documentContentToYXmlFragment,
  getDocumentSchemaVersion,
  isDocumentSchemaVersionAccepted,
} from "../collaboration/collaboration";
import { COLLABORATION_FRAGMENT_NAME } from "../collaboration/libs/constants/constants";
import {
  DocumentMarkType,
  DocumentNodeType,
  DocumentValidationRule,
} from "./libs/enums/enums";
import {
  getDocumentExcerpt,
  getDocumentSearchText,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import { documentContentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Узлы image и file (ADR-0022, решения 3 и 5): схема, пересборка перед
// записью, проверка Y.Doc, заголовок, excerpt, поисковый текст и версия схемы.

const ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";

const image = (
  attrs: Record<string, unknown> = {},
): Record<string, unknown> => {
  return {
    type: "image",
    attrs: { attachmentId: ID, alt: "A chart", ...attrs },
  };
};

const file = (attrs: Record<string, unknown> = {}): Record<string, unknown> => {
  return {
    type: "file",
    attrs: { attachmentId: ID, name: "report.pdf", size: 2048, ...attrs },
  };
};

const paragraph = (value?: string): Record<string, unknown> => {
  return value === undefined
    ? { type: "paragraph" }
    : { type: "paragraph", content: [{ type: "text", text: value }] };
};

const heading = (value: string): Record<string, unknown> => {
  return {
    type: "heading",
    attrs: { level: 1 },
    content: [{ type: "text", text: value }],
  };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

const isValid = (value: unknown): boolean => {
  return documentContentValidationSchema.safeParse(value).success;
};

describe("узлы image и file в схеме содержимого", () => {
  it("принимает картинку и файл на верхнем уровне, в цитате и в пункте списка", () => {
    expect(isValid(doc(image(), file()))).toBe(true);
    expect(
      isValid(doc({ type: "blockquote", content: [image(), file()] })),
    ).toBe(true);
    expect(
      isValid(
        doc({
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph("a"), image(), file()] },
          ],
        }),
      ),
    ).toBe(true);
  });

  it("alt может быть пропущен, имя и размер файла обязательны", () => {
    expect(isValid(doc({ type: "image", attrs: { attachmentId: ID } }))).toBe(
      true,
    );
    expect(isValid(doc({ type: "file", attrs: { attachmentId: ID } }))).toBe(
      false,
    );
    expect(isValid(doc({ type: "image" }))).toBe(false);
  });

  it("отказывает без id, с id не UUID или в верхнем регистре", () => {
    expect(isValid(doc(image({ attachmentId: undefined })))).toBe(false);
    expect(isValid(doc(image({ attachmentId: "not-a-uuid" })))).toBe(false);
    expect(isValid(doc(image({ attachmentId: ID.toUpperCase() })))).toBe(false);
    expect(isValid(doc(file({ attachmentId: 5 })))).toBe(false);
  });

  it("отказывает на любой лишний атрибут: src, documentId, url", () => {
    expect(isValid(doc(image({ src: "https://example.com/a.png" })))).toBe(
      false,
    );
    expect(isValid(doc(image({ documentId: ID })))).toBe(false);
    expect(isValid(doc(file({ href: "https://example.com" })))).toBe(false);
    expect(isValid(doc({ ...image(), content: [paragraph("x")] }))).toBe(false);
  });

  it("alt: до 200 кодовых точек, без управляющих символов", () => {
    const max = DocumentValidationRule.ATTACHMENT_ALT_MAX_LENGTH;

    expect(isValid(doc(image({ alt: "😀".repeat(max) })))).toBe(true);
    expect(isValid(doc(image({ alt: "😀".repeat(max + 1) })))).toBe(false);
    expect(isValid(doc(image({ alt: "a\nb" })))).toBe(false);
    expect(isValid(doc(image({ alt: "a\u0000b" })))).toBe(false);
    expect(isValid(doc(image({ alt: "\uD800" })))).toBe(false);
  });

  it("name: до 255 байт; size: целое от 0 до 25 MiB", () => {
    expect(isValid(doc(file({ name: "a".repeat(255) })))).toBe(true);
    expect(isValid(doc(file({ name: "a".repeat(256) })))).toBe(false);
    expect(isValid(doc(file({ name: "я".repeat(128) })))).toBe(false);
    expect(isValid(doc(file({ name: "a\tb" })))).toBe(false);
    expect(isValid(doc(file({ size: 0 })))).toBe(true);
    expect(isValid(doc(file({ size: 25 * 1024 * 1024 })))).toBe(true);
    expect(isValid(doc(file({ size: 25 * 1024 * 1024 + 1 })))).toBe(false);
    expect(isValid(doc(file({ size: -1 })))).toBe(false);
    expect(isValid(doc(file({ size: 1.5 })))).toBe(false);
  });

  it("не принимает узлы в выноске, пункте чек-листа и ячейке таблицы", () => {
    expect(
      isValid(
        doc({
          type: "callout",
          attrs: { variant: "info" },
          content: [paragraph("x"), image()],
        }),
      ),
    ).toBe(false);
    expect(
      isValid(
        doc({
          type: "taskList",
          content: [{ type: "taskItem", content: [image()] }],
        }),
      ),
    ).toBe(false);
    expect(
      isValid(
        doc({
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [{ type: "tableCell", content: [file()] }],
            },
          ],
        }),
      ),
    ).toBe(false);
  });
});

describe("sanitizeDocumentContent с узлами вложений", () => {
  it("пишет alt по умолчанию и оставляет только свои атрибуты", () => {
    const parsed = documentContentValidationSchema.parse(
      doc({ type: "image", attrs: { attachmentId: ID } }),
    );

    expect(sanitizeDocumentContent(parsed).content).toEqual([
      { type: "image", attrs: { attachmentId: ID, alt: "" } },
    ]);
  });

  it("идемпотентна и даёт содержимое, которое проходит схему", () => {
    const parsed = documentContentValidationSchema.parse(
      doc(heading("T"), image(), file({ name: "é.txt" })),
    );
    const once = sanitizeDocumentContent(parsed);

    expect(
      sanitizeDocumentContent(documentContentValidationSchema.parse(once)),
    ).toEqual(once);
    expect(isValid(once)).toBe(true);
    // NFC: «é» из двух кодовых точек сведено в одну.
    expect(once.content[2]).toEqual({
      type: "file",
      attrs: { attachmentId: ID, name: "é.txt", size: 2048 },
    });
  });
});

describe("заголовок, excerpt и поисковый текст", () => {
  const withNodes = sanitizeDocumentContent(
    documentContentValidationSchema.parse(
      doc(
        heading("Plan"),
        image({ alt: "secret alt" }),
        file({ name: "secret-name.pdf" }),
        paragraph("Body"),
      ),
    ),
  );
  const without = sanitizeDocumentContent(
    documentContentValidationSchema.parse(
      doc(heading("Plan"), paragraph("Body")),
    ),
  );

  it("не меняют ни заголовок, ни excerpt, ни search_text", () => {
    expect(getDocumentTitle({ content: withNodes, fallback: "" })).toBe(
      getDocumentTitle({ content: without, fallback: "" }),
    );
    expect(getDocumentExcerpt(withNodes)).toBe(getDocumentExcerpt(without));
    expect(getDocumentSearchText(withNodes)).toBe(
      getDocumentSearchText(without),
    );
    expect(getDocumentSearchText(withNodes)).not.toContain("secret");
  });
});

const toYDoc = (content: DocumentContent | Record<string, unknown>): Y.Doc => {
  const yDocument = new Y.Doc();

  documentContentToYXmlFragment(
    content as DocumentContent,
    yDocument.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return yDocument;
};

describe("checkYjsDocument с узлами вложений", () => {
  it("принимает документ с картинкой и файлом, не проверяя наличие файла", () => {
    const checked = checkYjsDocument(
      toYDoc(doc(heading("T"), image(), file(), paragraph())),
    );

    expect(checked?.repairs).toEqual([]);
    expect(checked?.content.content.map((block) => block.type)).toEqual([
      "heading",
      "image",
      "file",
      "paragraph",
    ]);
  });

  it("отказывает узлу с лишним атрибутом (4422 в комнате)", () => {
    expect(
      checkYjsDocument(
        toYDoc(doc(heading("T"), image({ src: "https://example.com/a.png" }))),
      ),
    ).toBeNull();
    expect(
      checkYjsDocument(toYDoc(doc(heading("T"), file({ size: "big" })))),
    ).toBeNull();
  });
});

describe("версия схемы и принятые прежние версии", () => {
  const types = {
    markTypes: Object.values(DocumentMarkType),
    nodeTypes: Object.values(DocumentNodeType),
  };

  it("прежняя версия — хеш типов узлов без image и file", () => {
    const previous = getDocumentSchemaVersion({
      ...types,
      nodeTypes: types.nodeTypes.filter(
        (type) => type !== "image" && type !== "file",
      ),
    });

    expect(previous).toBe("9bca6e84");
    expect(ACCEPTED_PREVIOUS_SCHEMA_VERSIONS).toEqual([previous]);
    expect(getDocumentSchemaVersion()).not.toBe(previous);
    // Pinned: a later change of the node or mark types changes this value
    // and fails here, which forces a decision about
    // ACCEPTED_PREVIOUS_SCHEMA_VERSIONS (it holds only the previous one).
    expect(getDocumentSchemaVersion()).toBe("27efd735");
  });

  it("принимает текущую и прежнюю версии и никакую другую", () => {
    expect(isDocumentSchemaVersionAccepted(getDocumentSchemaVersion())).toBe(
      true,
    );
    expect(isDocumentSchemaVersionAccepted("9bca6e84")).toBe(true);
    expect(isDocumentSchemaVersionAccepted("deadbeef")).toBe(false);
    expect(isDocumentSchemaVersionAccepted("")).toBe(false);
  });

  it("новая схема — надмножество старой: прежний JSON проходит без изменений", () => {
    const legacy = doc(
      heading("T"),
      paragraph("x"),
      { type: "horizontalRule" },
      {
        type: "codeBlock",
        attrs: { language: "plaintext" },
        content: [{ type: "text", text: "a" }],
      },
    );

    expect(isValid(legacy)).toBe(true);
  });
});
