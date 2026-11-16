import {
  COLLABORATION_FRAGMENT_NAME,
  decodeCollaborationState,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  documentCreateValidationSchema,
  DocumentValidationRule,
  getDocumentTitle,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { buildDocumentCopy } from "./build-document-copy.helper";

// Копия локальных правок как новый документ (ADR-0014, решение 6; тикет
// offline-resilience/03): из base и updates записей, в отдельном Y.Doc.

const toRecord = (doc: Y.Doc): { base: Uint8Array; updates: Uint8Array[] } => ({
  base: Y.encodeStateAsUpdate(doc),
  updates: [],
});

const createDoc = (content: unknown, options?: { gc: boolean }): Y.Doc => {
  const doc = new Y.Doc(options);

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(content),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return doc;
};

const readCopy = (state: string): unknown => {
  const doc = new Y.Doc();

  Y.applyUpdate(doc, decodeCollaborationState(state));

  return yXmlFragmentToDocumentContent(
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
};

const getTitle = (state: string): string => {
  return getDocumentTitle({
    content: sanitizeDocumentContent(
      documentContentValidationSchema.parse(readCopy(state)),
    ),
    fallback: "",
  });
};

const paragraph = (text: string): unknown => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const heading = (text: string): unknown => ({
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text }],
});

describe("buildDocumentCopy", () => {
  it("заголовок «Plan» — «Copy of Plan», текст на месте", () => {
    const copy = buildDocumentCopy([
      toRecord(
        createDoc({
          type: "doc",
          content: [heading("Plan"), paragraph("Typed offline")],
        }),
      ),
    ]);

    expect(copy).not.toBeNull();
    expect(getTitle(copy?.state ?? "")).toBe("Copy of Plan");
    expect(JSON.stringify(readCopy(copy?.state ?? ""))).toContain(
      "Typed offline",
    );
  });

  it("заголовок внутри цитаты — тот, что читает getDocumentTitle", () => {
    const copy = buildDocumentCopy([
      toRecord(
        createDoc({
          type: "doc",
          content: [
            paragraph("Intro"),
            { type: "blockquote", content: [heading("Nested")] },
          ],
        }),
      ),
    ]);

    expect(getTitle(copy?.state ?? "")).toBe("Copy of Nested");
  });

  it("без заголовка — первый блок «Copy of Untitled»", () => {
    const copy = buildDocumentCopy([
      toRecord(createDoc({ type: "doc", content: [paragraph("Only text")] })),
    ]);
    const content = readCopy(copy?.state ?? "");

    expect(content).toMatchObject({
      content: [
        {
          type: "heading",
          content: [{ type: "text", text: "Copy of Untitled" }],
        },
        { type: "paragraph", content: [{ text: "Only text" }] },
      ],
    });
  });

  it("пустой заголовок — «Copy of Untitled» в нём", () => {
    const copy = buildDocumentCopy([
      toRecord(
        createDoc({
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 1 } },
            paragraph("Body"),
          ],
        }),
      ),
    ]);

    expect(getTitle(copy?.state ?? "")).toBe("Copy of Untitled");
    expect(readCopy(copy?.state ?? "")).toMatchObject({
      content: [{ type: "heading" }, { type: "paragraph" }],
    });
  });

  it("base и updates нескольких записей собраны в одном Y.Doc", () => {
    const doc = createDoc({ type: "doc", content: [heading("Plan")] });
    const base = Y.encodeStateAsUpdate(doc);
    const before = Y.encodeStateVector(doc);
    const fragment = doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    documentContentToYXmlFragment(
      documentContentValidationSchema.parse({
        type: "doc",
        content: [paragraph("Later")],
      }),
      fragment,
    );

    const copy = buildDocumentCopy([
      { base, updates: [Y.encodeStateAsUpdate(doc, before)] },
    ]);

    expect(JSON.stringify(readCopy(copy?.state ?? ""))).toContain("Later");
  });

  it("метка code с другой меткой — после очистки копия проходит, code один", () => {
    const doc = new Y.Doc();
    const element = new Y.XmlElement("paragraph");

    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME).insert(0, [element]);

    const text = new Y.XmlText();

    element.insert(0, [text]);
    text.insert(0, "x = 1", { code: {}, bold: {} });

    const copy = buildDocumentCopy([toRecord(doc)]);

    expect(copy).not.toBeNull();
    expect(readCopy(copy?.state ?? "")).toMatchObject({
      content: [
        { type: "heading" },
        {
          type: "paragraph",
          content: [{ text: "x = 1", marks: [{ type: "code" }] }],
        },
      ],
    });
  });

  it("содержимое, которое не проходит и после очистки, — null", () => {
    const doc = new Y.Doc();

    doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .insert(0, [new Y.XmlElement("unknownBlock")]);

    expect(buildDocumentCopy([toRecord(doc)])).toBeNull();
  });

  it("нет ни одной записи, которую Yjs читает целиком, — null", () => {
    const doc = createDoc({ type: "doc", content: [heading("Plan")] });
    const before = Y.encodeStateVector(doc);

    doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .insert(1, [new Y.XmlElement("paragraph")]);

    // Только обновление без base: оно ждёт чужих structs.
    expect(
      buildDocumentCopy([
        { base: Y.encodeStateAsUpdate(doc, before), updates: [] },
      ]),
    ).toBeNull();
    expect(buildDocumentCopy([])).toBeNull();
  });

  it("Y.Doc с длинной историей удалений больше 1.1 MiB — копия проходит documentCreateValidationSchema", () => {
    const doc = createDoc(
      { type: "doc", content: [heading("Big"), paragraph("Kept")] },
      { gc: false },
    );
    const element = doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .get(1) as Y.XmlElement;
    const text = element.get(0) as Y.XmlText;

    for (let index = 0; index < 40; index += 1) {
      text.insert(0, "x".repeat(40_000));
      text.delete(0, 40_000);
    }

    const record = toRecord(doc);

    expect(record.base.byteLength).toBeGreaterThan(1.1 * 1024 * 1024);
    expect(Math.ceil(record.base.byteLength / 3) * 4).toBeGreaterThan(
      DocumentValidationRule.STATE_MAX_LENGTH,
    );

    const copy = buildDocumentCopy([record]);

    expect(copy).not.toBeNull();
    expect(
      documentCreateValidationSchema.safeParse({ state: copy?.state }).success,
    ).toBe(true);
    expect(getTitle(copy?.state ?? "")).toBe("Copy of Big");
  });

  it("replaces an image and a file with paragraphs of their names (ADR-0022)", () => {
    const heading = {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Report" }],
    };
    const doc = createDoc({
      type: "doc",
      content: [
        heading,
        {
          type: "image",
          attrs: {
            attachmentId: "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10",
            alt: "A chart",
          },
        },
        {
          type: "file",
          attrs: {
            attachmentId: "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21",
            name: "report.pdf",
            size: 2048,
          },
        },
        { type: "paragraph" },
      ],
    });
    const copy = buildDocumentCopy([toRecord(doc)]);

    expect(copy).not.toBeNull();

    const json = JSON.stringify(readCopy(copy?.state ?? ""));

    expect(json).not.toContain("attachmentId");
    expect(json).not.toMatch(/"type":"image"/);
    expect(json).not.toMatch(/"type":"file"/);
    expect(json).toContain("A chart");
    expect(json).toContain("report.pdf");
  });
});
