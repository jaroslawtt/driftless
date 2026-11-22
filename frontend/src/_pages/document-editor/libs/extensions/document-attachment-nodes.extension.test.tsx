import { readFileSync } from "node:fs";
import path from "node:path";
import { documentContentValidationSchema } from "@shared/index";
import { type Extensions, Editor, type JSONContent } from "@tiptap/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { getDocumentExtensions } from "./get-document-extensions";

// Узлы image и file (ADR-0022, решение 3): документ приходит опцией, а не
// атрибутом; чужой <img src> узла не создаёт; статический рендер повторяет
// HTML редактора.

const IMAGE_ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";
const FILE_ID = "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21";
const DOCUMENT_ID = "11111111-2222-4333-8444-555555555555";

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "T" }],
    },
    { type: "image", attrs: { attachmentId: IMAGE_ID, alt: "A chart" } },
    {
      type: "file",
      attrs: { attachmentId: FILE_ID, name: "report.pdf", size: 2048 },
    },
    { type: "paragraph" },
  ],
} satisfies JSONContent;

const EXTERNAL_SRC = "https://example.com/a.png";

// name="value": a string with double quotes inside is rewritten back and
// forth by the linter and Prettier, so it is built here.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

const editors: Editor[] = [];

const createEditor = (
  content: JSONContent | string,
  documentId: null | string = DOCUMENT_ID,
): Editor => {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: getDocumentExtensions("", {
      attachmentSource:
        documentId === null ? null : { kind: "document", documentId },
    }),
    content,
  });

  editors.push(editor);

  return editor;
};

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.destroy();
  });
});

describe("DocumentImage и DocumentFile", () => {
  it("рисуют адрес из опции documentId и id вложения", () => {
    const { dom } = createEditor(CONTENT).view;
    const image = dom.querySelector("img");

    expect(image?.getAttribute("src")).toBe(
      `/api/documents/${DOCUMENT_ID}/attachments/${IMAGE_ID}`,
    );
    expect(image?.getAttribute("alt")).toBe("A chart");
    expect(image?.getAttribute("loading")).toBe("lazy");

    const link = dom.querySelector("a.document-file-download");

    expect(link?.getAttribute("href")).toBe(
      `/api/documents/${DOCUMENT_ID}/attachments/${FILE_ID}`,
    );
    expect(link?.textContent).toBe("Download");
    expect(dom.querySelector(".document-file-name")?.textContent).toBe(
      "report.pdf",
    );
    expect(dom.querySelector(".document-file-size")?.textContent).toBe(
      "2.0 KB",
    );
  });

  it("с isImageEager картинка грузится сразу, а не лениво (страница печати)", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: getDocumentExtensions("", {
        attachmentSource: { kind: "document", documentId: DOCUMENT_ID },
        isImageEager: true,
      }),
      content: CONTENT,
    });

    editors.push(editor);

    const image = editor.view.dom.querySelector("img");

    expect(image?.getAttribute("loading")).toBe("eager");
    expect(editor.getHTML()).not.toContain(attribute("loading", "lazy"));
  });

  it("без documentId показывают «File unavailable» и не строят адрес", () => {
    const { dom } = createEditor(CONTENT, null).view;

    expect(dom.querySelector("img")).toBeNull();
    expect(dom.querySelector("a.document-file-download")).toBeNull();
    expect(dom.textContent).toContain("File unavailable");
    expect(dom.innerHTML).not.toContain("/api/documents/");
  });

  it("id документа не попадает в JSON узлов, а копия HTML берёт адрес целевого документа", () => {
    const editor = createEditor(CONTENT);
    const image = editor.getJSON().content?.[1];

    expect(image?.attrs).toEqual({ attachmentId: IMAGE_ID, alt: "A chart" });
    expect(JSON.stringify(editor.getJSON())).not.toContain(DOCUMENT_ID);

    // Вставка той же разметки в редактор другого документа даёт адрес
    // другого документа.
    const otherDocument = "99999999-2222-4333-8444-555555555555";
    const other = createEditor(editor.getHTML(), otherDocument);

    expect(other.view.dom.querySelector("img")?.getAttribute("src")).toBe(
      `/api/documents/${otherDocument}/attachments/${IMAGE_ID}`,
    );
  });

  it("чужой <img src> и узлы без своих data-* узла не создают", () => {
    const editor = createEditor(
      [
        "<p>text</p>",
        `<img ${attribute("src", EXTERNAL_SRC)} ${attribute("alt", "x")}>`,
        `<img ${attribute("data-attachment-id", IMAGE_ID)} ${attribute("src", EXTERNAL_SRC)}>`,
        `<div ${attribute("data-type", "image")}></div>`,
        `<div data-type="image" data-attachment-id="${IMAGE_ID.toUpperCase()}"></div>`,
        `<div ${attribute("data-type", "file")} ${attribute("data-attachment-id", "not-a-uuid")}></div>`,
      ].join(""),
    );

    expect(JSON.stringify(editor.getJSON())).not.toMatch(/"image"|"file"/);
    expect(editor.getHTML()).not.toContain("example.com");
  });

  it("читают из своих data-* и сбрасывают всё остальное", () => {
    const editor = createEditor(
      `<div data-type="image" data-attachment-id="${IMAGE_ID}" data-alt="Alt" data-src="https://example.com/a.png" src="https://example.com/b.png"></div>` +
        `<div data-type="file" data-attachment-id="${FILE_ID}" data-name="a.txt" data-size="-3"></div>`,
    );

    expect(editor.getJSON().content).toEqual([
      { type: "image", attrs: { attachmentId: IMAGE_ID, alt: "Alt" } },
      {
        type: "file",
        attrs: { attachmentId: FILE_ID, name: "a.txt", size: 0 },
      },
    ]);
  });

  describe("вставка приводит значения к схеме содержимого", () => {
    const pasteFile = (name: string, size: string): Editor => {
      return createEditor(
        `<div ${attribute("data-type", "file")} ${attribute("data-attachment-id", FILE_ID)} ${attribute("data-name", name)} ${attribute("data-size", size)}></div>`,
      );
    };

    const expectValid = (editor: Editor): void => {
      const result = documentContentValidationSchema.safeParse(
        editor.getJSON(),
      );

      expect(result.error?.issues).toBeUndefined();
      expect(result.success).toBe(true);
    };

    it("alt длиннее 200 кодовых точек обрезается", () => {
      const editor = createEditor(
        `<div ${attribute("data-type", "image")} ${attribute("data-attachment-id", IMAGE_ID)} ${attribute("data-alt", "😀".repeat(300))}></div>`,
      );

      expect(editor.getJSON().content?.[0]?.attrs?.["alt"]).toBe(
        "😀".repeat(200),
      );
      expectValid(editor);
    });

    it("имя в 5 КБ обрезается до 255 байт по границе кодовой точки", () => {
      const editor = pasteFile("я".repeat(2500), "1");
      const name = editor.getJSON().content?.[0]?.attrs?.["name"];

      expect(new TextEncoder().encode(String(name)).length).toBeLessThanOrEqual(
        255,
      );
      expectValid(editor);
    });

    it("перевод строки и управляющие символы в имени удаляются", () => {
      const editor = pasteFile("a&#10;b&#9;c&#1;d.txt", "1");

      expect(editor.getJSON().content?.[0]?.attrs?.["name"]).toBe("abcd.txt");
      expectValid(editor);
    });

    it("огромный, отрицательный и дробный размер приводятся к 0..25 MiB", () => {
      const huge = pasteFile("a.txt", "999999999999");

      expect(huge.getJSON().content?.[0]?.attrs?.["size"]).toBe(
        25 * 1024 * 1024,
      );
      expectValid(huge);
      expect(
        pasteFile("a.txt", "-5").getJSON().content?.[0]?.attrs?.["size"],
      ).toBe(0);
      expect(
        pasteFile("a.txt", "1.5").getJSON().content?.[0]?.attrs?.["size"],
      ).toBe(0);
    });
  });

  it("ошибка загрузки картинки заменяет её на «File unavailable»", () => {
    const { dom } = createEditor(CONTENT).view;
    const image = dom.querySelector("img");

    image?.dispatchEvent(new Event("error"));

    expect(dom.querySelector("img")).toBeNull();
    expect(dom.querySelector(".document-image")?.textContent).toBe(
      "File unavailable",
    );
  });

  it("статический рендер даёт тот же HTML узлов, что редактор", () => {
    const extensions: Extensions = getDocumentExtensions("", {
      attachmentSource: { kind: "document", documentId: DOCUMENT_ID },
    });
    const editor = createEditor(CONTENT);
    const markup = renderToStaticMarkup(
      <StaticDocumentContent
        content={CONTENT}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );
    const container = document.createElement("div");

    container.innerHTML = markup;

    for (const selector of [".document-image", ".document-file"]) {
      // ProseMirror marks a draggable node view itself; it changes no layout.
      const fromEditor = editor.view.dom
        .querySelector(selector)
        ?.outerHTML.replace(` ${attribute("draggable", "true")}`, "");
      const fromStatic = container.querySelector(selector)?.outerHTML;

      expect(fromStatic).toBeDefined();
      expect(fromStatic).toBe(fromEditor);
    }
  });
});

// Подложка картинки (ADR-0028, решение 7): одно правило CSS рисует и узел
// редактора, и статический рендер; разметка у них одна и та же.
describe("подложка картинки в тёмной теме", () => {
  const globals = readFileSync(
    path.resolve(__dirname, "../../../../app/globals.css"),
    "utf8",
  );

  it("редактор и статический рендер дают картинке одни и те же классы", () => {
    const extensions: Extensions = getDocumentExtensions("", {
      attachmentSource: { kind: "document", documentId: DOCUMENT_ID },
    });
    const editor = createEditor(CONTENT);
    const container = document.createElement("div");

    container.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={CONTENT}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    const fromEditor = editor.view.dom.querySelector(".document-image");
    const fromStatic = container.querySelector(".document-image");

    expect(fromStatic?.className).toBe("document-image");
    expect(fromEditor?.className).toBe(fromStatic?.className);
    expect(fromEditor?.querySelector("img")?.className).toBe(
      fromStatic?.querySelector("img")?.className,
    );
  });

  it("правило .document-image img кладёт под картинку --image-backing", () => {
    expect(globals).toMatch(
      /& \.document-image img \{[^}]*background-color: var\(--image-backing\);/,
    );
    expect(globals).toMatch(
      /\.dark \{[\s\S]*?--image-backing: oklch\(1 0 0\);/,
    );
  });
});
