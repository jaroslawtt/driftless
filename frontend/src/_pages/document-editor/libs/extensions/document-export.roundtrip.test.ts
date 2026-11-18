import {
  type DocumentContent,
  contentToHtml,
  sanitizeDocumentContent,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import { getDocumentExtensions } from "./get-document-extensions";

// Обратный разбор выгрузки (ADR-0025, тикет export-import/02): HTML из
// contentToHtml, прочитанный редактором (тот же разбор, что у generateJSON из
// @tiptap/html: он строит документ из HTML схемой getDocumentExtensions),
// даёт тот же JSON, кроме id вложений, которые импорт заменяет.

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

// Документ со всеми узлами и метками, какие умеет редактор; вложения тоже.
const EVERY_NODE_AND_MARK_HTML = [
  "<h1>Title</h1>",
  "<h2>Section</h2>",
  "<h3>Subsection</h3>",
  // Выравнивание абзаца и заголовка (ADR-0009): textAlign в attrs обоих.
  `<p ${attribute("style", "text-align: center")}>Centered</p>`,
  `<h2 ${attribute("style", "text-align: center")}>Centered section</h2>`,
  "<p>",
  "<strong>bold</strong> <em>italic</em> <s>strike</s> <u>underline</u>",
  "<br>",
  `<a ${attribute("href", "https://example.com")}>link</a>`,
  `<mark ${attribute("data-color", "green")}>highlight</mark>`,
  " <code>code</code>",
  "</p>",
  // Блок кода с языком из списка (ADR-0009, решение 5): текст с переносом
  // строки и отступом.
  `<pre><code ${attribute("class", "language-typescript")}>`,
  "const a = 1;\n  return a;\n",
  "</code></pre>",
  "<blockquote><p>Quote</p></blockquote>",
  "<ul><li><p>Bullet</p><ul><li><p>Nested bullet</p></li></ul></li></ul>",
  `<ol ${attribute("start", "3")} ${attribute("type", "a")}><li><p>Third</p>`,
  "<ol><li><p>Nested number</p></li></ol></li></ol>",
  `<ol ${attribute("start", "x")} ${attribute("type", "disc")}>`,
  "<li><p>Unparsed start and style</p></li></ol>",
  `<ul ${attribute("data-type", "taskList")}>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "true")}><p>Done</p></li>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "false")}><p>To do</p></li>`,
  "</ul>",
  "<hr>",
  // Вложения (ADR-0022): картинка и файл читаются только из своих data-*.
  `<div ${attribute("data-type", "image")} ${attribute("data-attachment-id", "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10")} ${attribute("data-alt", "A chart")}></div>`,
  `<div ${attribute("data-type", "file")} ${attribute("data-attachment-id", "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21")} ${attribute("data-name", "report.pdf")} ${attribute("data-size", "2048")}></div>`,
  `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "info")}>`,
  "<p>Info</p><ul><li><p>In a callout</p></li></ul></aside>",
  `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "warning")}>`,
  "<p>Warning</p>",
  // Абзац в callout — обычный абзац: выравнивание и выделение цветом тоже.
  `<p ${attribute("style", "text-align: center")}>`,
  `<mark ${attribute("data-color", "yellow")}>Centered in a callout</mark>`,
  "</p></aside>",
  // Таблица (ADR-0009, решение 7): строка заголовков, ширина столбца,
  // объединённая ячейка и абзац в ячейке с выравниванием и выделением.
  "<table><tbody>",
  `<tr><th ${attribute("colwidth", "120")}><p>Name</p></th><th><p>Role</p></th></tr>`,
  `<tr><td ${attribute("colspan", "2")} ${attribute("colwidth", "120,0")}>`,
  `<p ${attribute("style", "text-align: right")}>`,
  `<mark ${attribute("data-color", "blue")}>Merged</mark> <strong>cell</strong>`,
  "</p></td></tr>",
  "</tbody></table>",
].join("");

const editors: Editor[] = [];

const readJson = (html: string): DocumentContent => {
  const editor = new Editor({
    extensions: getDocumentExtensions(""),
    content: html,
  });

  editors.push(editor);

  return sanitizeDocumentContent(editor.getJSON() as never);
};

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.destroy();
  }
});

// Узлы вложений сравниваются без attachmentId.
const withoutAttachmentIds = (node: JSONContent): JSONContent => {
  const { attrs, content, ...rest } = node;
  const otherAttrs = Object.fromEntries(
    Object.entries(attrs ?? {}).filter(([key]) => key !== "attachmentId"),
  );

  return {
    ...rest,
    ...(attrs === undefined ? {} : { attrs: otherAttrs }),
    ...(content === undefined
      ? {}
      : { content: content.map(withoutAttachmentIds) }),
  };
};

describe("contentToHtml, прочитанный редактором", () => {
  it("даёт тот же JSON для документа со всеми узлами и метками", () => {
    const original = readJson(EVERY_NODE_AND_MARK_HTML);
    const attachments = new Map([
      [
        "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10",
        { name: "chart.png", isAvailable: true },
      ],
      [
        "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21",
        { name: "report.pdf", isAvailable: true },
      ],
    ]);
    const { text } = contentToHtml(original, { attachments });
    const restored = readJson(text);

    // Документ не пуст: в нём есть то, что сравнивается.
    const json = JSON.stringify(original);

    for (const type of [
      "table",
      "taskList",
      "callout",
      "image",
      "file",
      "codeBlock",
      "highlight",
      "underline",
    ]) {
      expect(json).toContain(`"${type}"`);
    }

    expect(withoutAttachmentIds(restored as JSONContent)).toEqual(
      withoutAttachmentIds(original as JSONContent),
    );
  });

  it("читает недоступные вложения как те же узлы", () => {
    const original = readJson(EVERY_NODE_AND_MARK_HTML);
    const { text } = contentToHtml(original, { attachments: new Map() });

    expect(withoutAttachmentIds(readJson(text) as JSONContent)).toEqual(
      withoutAttachmentIds(original as JSONContent),
    );
  });

  it("не пропускает скрипт и javascript: из текста", () => {
    const original = readJson(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p><p>x</p>",
    );
    const { text } = contentToHtml(original, { attachments: new Map() });

    expect(text).not.toContain("<script");
    expect(JSON.stringify(readJson(text))).toContain("<script>alert(1)");
  });
});
