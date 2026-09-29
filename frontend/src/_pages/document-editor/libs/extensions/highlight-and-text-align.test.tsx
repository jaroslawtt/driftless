import { documentContentValidationSchema } from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { getDocumentExtensions } from "./get-document-extensions";

// Выделение цветом и выравнивание (ADR-0009, решения 3, 4 и 9): в JSON
// попадают только ключ палитры и разрешённое выравнивание, откуда бы ни
// пришёл HTML, а статичный рендер до маунта рисует то же, что редактор.

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

let editor: Editor | null = null;

const createEditor = (content: JSONContent | string): Editor => {
  editor = new Editor({ extensions: getDocumentExtensions(""), content });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

// Цвета всех меток выделения в документе, по порядку.
const getHighlightColors = (json: JSONContent): unknown[] => {
  const own = (json.marks ?? [])
    .filter((mark) => mark.type === "highlight")
    .map((mark) => mark.attrs?.["color"]);

  return [...own, ...(json.content ?? []).flatMap(getHighlightColors)];
};

describe("DocumentHighlight: вставленный HTML", () => {
  it.each([
    [`<mark ${attribute("data-color", "#ff0000")}>x</mark>`, "yellow"],
    [`<mark ${attribute("style", "background-color: red")}>x</mark>`, "yellow"],
    [`<mark ${attribute("data-color", "red; x: y")}>x</mark>`, "yellow"],
    [`<mark ${attribute("data-color", "")}>x</mark>`, "yellow"],
    ["<mark>x</mark>", "yellow"],
    [`<mark ${attribute("data-color", "purple")}>x</mark>`, "purple"],
  ])("%s хранится с цветом %s и проходит схему", (html, color) => {
    const json = createEditor(`<p>${html}</p>`).getJSON();

    expect(getHighlightColors(json)).toEqual([color]);
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it("рисует <mark data-color> без inline style", () => {
    const html = createEditor(
      `<p><mark ${attribute("data-color", "blue")}>x</mark></p>`,
    ).getHTML();
    const mark = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector("mark");

    expect(mark?.getAttribute("data-color")).toBe("blue");
    expect(mark?.hasAttribute("style")).toBe(false);
  });
});

describe("TextAlign: вставленный HTML", () => {
  const getAlignments = (html: string): unknown[] => {
    return (createEditor(html).getJSON().content ?? []).map(
      (block) => block.attrs?.["textAlign"],
    );
  };

  it("justify и чужое значение — без выравнивания, center и right сохраняются", () => {
    expect(
      getAlignments(
        [
          `<p ${attribute("style", "text-align: justify")}>a</p>`,
          `<p ${attribute("style", "text-align: start")}>b</p>`,
          `<p ${attribute("style", "text-align: right")}>c</p>`,
          `<h2 ${attribute("style", "text-align: center")}>d</h2>`,
          "<p>e</p>",
        ].join(""),
      ),
    ).toEqual([null, null, "right", "center", null]);
  });

  it("Mod-Shift-J (justify) не выравнивает абзац", () => {
    const current = createEditor("<p>a</p>");

    expect(current.commands.setTextAlign("justify")).toBe(false);
    expect(current.getJSON().content?.[0]?.attrs?.["textAlign"]).toBeNull();
  });
});

// Элементы в порядке обхода: тег, выравнивание, цвет и inline style у mark.
const describeElements = (root: Element): string[] => {
  return Array.from(root.querySelectorAll("*"), (element) => {
    const style = (element as HTMLElement).style;

    return [
      element.tagName.toLowerCase(),
      style.textAlign,
      element.getAttribute("data-color") ?? "",
      element.tagName === "MARK" ? String(element.hasAttribute("style")) : "",
    ].join(":");
  });
};

describe("статичный рендер", () => {
  it("выровненные абзацы, заголовок и выделение совпадают с HTML редактора", () => {
    const content: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1, textAlign: "center" },
          content: [{ type: "text", text: "Title" }],
        },
        {
          type: "paragraph",
          attrs: { textAlign: "right" },
          content: [
            { type: "text", text: "plain " },
            {
              type: "text",
              text: "marked",
              marks: [{ type: "highlight", attrs: { color: "red" } }],
            },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  attrs: { textAlign: "center" },
                  content: [{ type: "text", text: "item" }],
                },
              ],
            },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "left" }] },
      ],
    };
    const extensions = getDocumentExtensions("");
    const staticRoot = document.createElement("div");

    staticRoot.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={content}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    const editorRoot = document.createElement("div");

    editorRoot.innerHTML = createEditor(content).getHTML();

    const staticContent = staticRoot.querySelector(".document-content");

    expect(staticContent).not.toBeNull();
    expect(describeElements(staticContent as Element)).toEqual(
      describeElements(editorRoot),
    );
    expect(describeElements(editorRoot)).toEqual([
      "h1:center::",
      "p:right::",
      "mark::red:false",
      "ul:::",
      "li:::",
      "p:center::",
      "p:::",
    ]);
  });
});
