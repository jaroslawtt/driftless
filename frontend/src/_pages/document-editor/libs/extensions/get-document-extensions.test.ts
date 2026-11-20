import { Editor } from "@tiptap/react";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { Doc } from "yjs";
import { getDocumentExtensions } from "./get-document-extensions";

// Ссылки, которые в браузере исполняются как javascript:. Разбор URL в
// браузере выбрасывает табуляцию и переводы строки где угодно в адресе, так
// что снаружи схема выглядит безобидной, а по клику запускается скрипт.
const JAVASCRIPT_HREFS = [
  "java&#x09;script:80/alert(1)",
  "javascript&#x0A;:80/alert(1)",
  "jav&#x0D;ascript:1/alert(1)",
];

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

let editor: Editor | null = null;

const createEditor = (): Editor => {
  editor = new Editor({ extensions: getDocumentExtensions("") });

  return editor;
};

// Вставка из буфера так, как её разбирает ProseMirror. В jsdom нет
// ClipboardEvent, который pasteHTML создаёт сам, поэтому событие передаётся.
const paste = (current: Editor, html: string): void => {
  current.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const getLinkMarks = (current: Editor): unknown[] => {
  const marks: unknown[] = [];

  current.state.doc.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name === "link") {
        marks.push(mark.attrs);
      }
    }
  });

  return marks;
};

describe("getDocumentExtensions: ссылки из HTML", () => {
  it.each(JAVASCRIPT_HREFS)(
    "setContent с href=%j не создаёт ссылку",
    (href) => {
      const current = createEditor();

      current.commands.setContent(`<p><a href="${href}">click</a></p>`);

      expect(getLinkMarks(current)).toEqual([]);
      expect(current.getHTML()).not.toMatch(/script\s*:/i);
      expect(current.getText()).toBe("click");
    },
  );

  it.each(JAVASCRIPT_HREFS)(
    "вставка HTML с href=%j не создаёт ссылку",
    (href) => {
      const current = createEditor();

      paste(current, `<p><a href="${href}">click</a></p>`);

      expect(getLinkMarks(current)).toEqual([]);
      expect(current.getHTML()).not.toMatch(/script\s*:/i);
    },
  );

  it("разрешённая ссылка сохраняется, а target и rel всегда свои", () => {
    const current = createEditor();

    paste(
      current,
      `<p><a ${attribute("href", "https://example.com/a")} ${attribute("target", "_self")} ${attribute("rel", "opener")}>safe</a></p>`,
    );

    expect(getLinkMarks(current)).toEqual([
      expect.objectContaining({
        href: "https://example.com/a",
        target: "_blank",
        rel: "noopener noreferrer nofollow",
      }),
    ]);

    const html = current.getHTML();

    expect(html).toContain(attribute("target", "_blank"));
    expect(html).toContain(attribute("rel", "noopener noreferrer nofollow"));
    expect(html).not.toContain(attribute("rel", "opener"));
    expect(html).not.toContain("_self");
  });

  it("команда setLink не переопределяет target и rel", () => {
    const current = createEditor();

    current.commands.setContent("<p>safe</p>");
    current.commands.selectAll();
    current.commands.setLink({
      href: "https://example.com",
      target: "_self",
      rel: "opener",
    });

    expect(current.getHTML()).toContain(
      `${attribute("target", "_blank")} ${attribute("rel", "noopener noreferrer nofollow")}`,
    );
  });

  // Класс из вставленного HTML растянул бы невидимую ссылку на весь экран
  // (fixed inset-0 z-50 opacity-0): любой клик по странице уходил бы по ней.
  it("class и title из вставленного HTML не доходят до ссылки", () => {
    const current = createEditor();
    const overlay = "fixed inset-0 z-50 opacity-0 w-screen h-screen";

    paste(
      current,
      `<p><a ${attribute("href", "https://ok.example")} ${attribute("class", overlay)} ${attribute("title", "Click me")}>ok</a></p>`,
    );

    const html = current.getHTML();

    expect(html).toContain(attribute("href", "https://ok.example/"));
    expect(html).not.toContain("class=");
    expect(html).not.toContain("title=");
    expect(getLinkMarks(current)).toEqual([
      expect.objectContaining({ class: null, title: null }),
    ]);
  });

  // JSON из другого источника (потом — из backend) с такими атрибутами:
  // ни редактор, ни статичный рендер до маунта их не выводят.
  it("class и title из JSON не выводятся ни редактором, ни статичным рендером", () => {
    const content = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "ok",
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: "https://ok.example/",
                    class: "fixed inset-0 z-50 opacity-0",
                    title: "Click me",
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const extensions = getDocumentExtensions("");
    const current = createEditor();

    current.commands.setContent(content);

    const staticHtml = renderToStaticMarkup(
      renderToReactElement({ content, extensions }),
    );

    for (const html of [current.getHTML(), staticHtml]) {
      expect(html).toContain(attribute("href", "https://ok.example/"));
      expect(html).not.toContain("class=");
      expect(html).not.toContain("title=");
    }
  });
});

describe("getDocumentExtensions: comment anchors (ADR-0019)", () => {
  const names = (extensions: ReturnType<typeof getDocumentExtensions>) => {
    return extensions.map((extension) => extension.name);
  };

  it("is added with collaboration, to an editable editor and a viewer's, and to nothing else", () => {
    const document = new Doc();

    for (const isEditable of [true, false]) {
      expect(
        names(
          getDocumentExtensions("", {
            isEditable,
            collaboration: { document },
          }),
        ),
      ).toContain("documentCommentAnchors");
    }

    expect(
      names(getDocumentExtensions("", { isEditable: true })),
    ).not.toContain("documentCommentAnchors");
    expect(names(getDocumentExtensions(""))).not.toContain(
      "documentCommentAnchors",
    );
  });

  it("the static render has no anchor class, whatever the document", () => {
    const content = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }],
    };
    const html = renderToStaticMarkup(
      renderToReactElement({
        content,
        extensions: getDocumentExtensions("", { isEditable: false }),
        options: { unhandledNode: () => null },
      }),
    );

    expect(html).not.toContain("comment-anchor");
  });
});

describe("the editor's extension list and the comparison marks (ADR-0027)", () => {
  it("does not hold the preview's change marks or attributes", () => {
    const names = getDocumentExtensions("", { isEditable: true }).map(
      (extension) => extension.name,
    );

    expect(names).not.toContain("diffInsert");
    expect(names).not.toContain("diffDelete");
    expect(names).not.toContain("diffBlockAttributes");
  });
});
