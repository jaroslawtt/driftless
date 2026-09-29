import { documentContentValidationSchema } from "@shared/index";
import { act, within } from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/react";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { setCallout } from "../helpers/set-callout.helper";
import { getDocumentExtensions } from "./get-document-extensions";

// Разделитель и callout в редакторе (ADR-0009, решения 1, 3 и 9): вставка из
// HTML, клавиши Enter и Backspace, смена варианта, статичный рендер до
// маунта и режим чтения.

beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(),
  documentUpdateAction: vi.fn(),
}));

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

let editor: Editor | null = null;

const createEditor = (content?: JSONContent | string): Editor => {
  editor = new Editor({
    extensions: getDocumentExtensions(""),
    ...(content === undefined ? {} : { content }),
  });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

// Вставка из буфера так, как её разбирает ProseMirror. В jsdom нет
// ClipboardEvent, который pasteHTML создаёт сам, поэтому событие передаётся.
const paste = (current: Editor, html: string): void => {
  current.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
};

// Нажатие клавиши так, как его получает ProseMirror.
const press = (current: Editor, key: string): void => {
  current.view.someProp("handleKeyDown", (handleKeyDown) => {
    return handleKeyDown(current.view, new KeyboardEvent("keydown", { key }));
  });
};

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

const paragraph = (value?: string): JSONContent => {
  return value === undefined
    ? { type: "paragraph" }
    : { type: "paragraph", content: [text(value)] };
};

const callout = (variant: string, ...content: JSONContent[]): JSONContent => {
  return { type: "callout", attrs: { variant }, content };
};

const doc = (...content: JSONContent[]): JSONContent => {
  return { type: "doc", content };
};

const TITLE: JSONContent = {
  type: "heading",
  attrs: { level: 1 },
  content: [text("Title")],
};

// Позиция внутри блока: start — начало текста index-го ребёнка callout,
// стоящего в документе на месте calloutIndex.
const positionInCallout = (
  current: Editor,
  calloutIndex: number,
  childIndex: number,
): number => {
  let position = 0;

  for (let index = 0; index < calloutIndex; index += 1) {
    position += current.state.doc.child(index).nodeSize;
  }

  const node = current.state.doc.child(calloutIndex);

  // Внутрь callout.
  position += 1;

  for (let index = 0; index < childIndex; index += 1) {
    position += node.child(index).nodeSize;
  }

  // Внутрь абзаца.
  return position + 1;
};

describe("callout: вставленный HTML", () => {
  it.each([
    ["danger", "info"],
    ["", "info"],
    ["warning", "warning"],
    ["info", "info"],
  ])("data-variant=%j становится %j", (variant, expected) => {
    const current = createEditor(doc(TITLE, paragraph()));

    current.commands.setTextSelection(current.state.doc.content.size - 1);
    paste(
      current,
      `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", variant)}><p>Pasted</p></aside>`,
    );

    const json = current.getJSON();
    const pasted = json.content?.find((block) => block.type === "callout");

    expect(pasted?.attrs).toEqual({ variant: expected });
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it("aside без data-variant — info; заголовок внутри не остаётся в callout", () => {
    const json = createEditor(
      `<h1>T</h1><aside ${attribute("data-type", "callout")}><p>a</p><h2>b</h2></aside>`,
    ).getJSON();

    expect(json.content?.[1]).toMatchObject({
      type: "callout",
      attrs: { variant: "info" },
    });
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });
});

describe("callout: клавиши", () => {
  it("Enter в пустом последнем абзаце выводит курсор из callout", () => {
    const current = createEditor(
      doc(
        TITLE,
        callout("warning", paragraph("Note"), paragraph()),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("warning", paragraph("Note")),
      paragraph(),
      paragraph("After"),
    ]);
    // Курсор в строке под callout.
    expect(current.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(current.state.selection.$from.depth).toBe(1);
    expect(current.state.selection.$from.index(0)).toBe(2);
  });

  it("Enter в пустом абзаце не в конце добавляет строку, а не делит callout", () => {
    const current = createEditor(
      doc(
        TITLE,
        callout("info", paragraph("a"), paragraph(), paragraph("b")),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("info", paragraph("a"), paragraph(), paragraph(), paragraph("b")),
      paragraph("After"),
    ]);
  });

  it("Enter в непустом абзаце делит абзац внутри callout", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("ab")), paragraph("After")),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 0) + 1);
    press(current, "Enter");

    expect(current.getJSON().content).toEqual([
      TITLE,
      callout("info", paragraph("a"), paragraph("b")),
      paragraph("After"),
    ]);
  });

  it("Backspace в начале пустого единственного абзаца убирает callout, строка остаётся", () => {
    const current = createEditor(
      doc(TITLE, callout("warning", paragraph()), paragraph("After")),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 0));
    press(current, "Backspace");

    expect(current.getJSON().content).toEqual([
      TITLE,
      paragraph(),
      paragraph("After"),
    ]);
    expect(current.state.selection.$from.index(0)).toBe(1);
  });

  // Backspace здесь — поведение ProseMirror (joinBackward поднимает строку
  // из callout); test держит его и тогда, когда выше не текст, а разделитель.
  it("Backspace в пустом единственном абзаце callout под разделителем: строка остаётся", () => {
    const current = createEditor(
      doc(
        TITLE,
        { type: "horizontalRule" },
        callout("info", paragraph()),
        paragraph("After"),
      ),
    );

    current.commands.setTextSelection(positionInCallout(current, 2, 0));
    press(current, "Backspace");

    expect(current.getJSON().content).toEqual([
      TITLE,
      { type: "horizontalRule" },
      paragraph(),
      paragraph("After"),
    ]);
    expect(current.state.selection.$from.index(0)).toBe(2);
    expect(current.state.selection.$from.parent.type.name).toBe("paragraph");
  });

  it("Backspace в пустом абзаце, когда в callout есть ещё строки, callout не убирает", () => {
    const current = createEditor(
      doc(TITLE, callout("info", paragraph("a"), paragraph())),
    );

    current.commands.setTextSelection(positionInCallout(current, 1, 1));
    press(current, "Backspace");

    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", paragraph("a")),
    );
  });
});

describe("callout: setCallout", () => {
  it("оборачивает абзац в callout, внутри callout меняет вариант", () => {
    const current = createEditor(doc(TITLE, paragraph("Note")));

    current.commands.setTextSelection(current.state.doc.content.size - 2);
    setCallout(current.chain(), "warning").run();

    expect(current.getJSON().content?.[1]).toEqual(
      callout("warning", paragraph("Note")),
    );

    setCallout(current.chain(), "info").run();

    expect(current.getJSON().content?.[1]).toEqual(
      callout("info", paragraph("Note")),
    );
  });

  it("в заголовке и в пункте чек-листа не применяется", () => {
    const current = createEditor(
      doc(TITLE, {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [paragraph("Task")],
          },
        ],
      }),
    );

    current.commands.setTextSelection(2);
    expect(setCallout(current.can().chain(), "info").run()).toBe(false);

    current.commands.setTextSelection(current.state.doc.content.size - 4);
    expect(setCallout(current.can().chain(), "info").run()).toBe(false);
  });
});

describe("разделитель: setHorizontalRule", () => {
  it("в пункте чек-листа делит список, документ проходит схему shared", () => {
    const current = createEditor(
      doc(TITLE, {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [paragraph("One")],
          },
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [paragraph("Two")],
          },
        ],
      }),
    );

    // Конец текста первого пункта: заголовок (7), список, пункт, абзац.
    current.commands.setTextSelection(7 + 3 + "One".length);

    expect(current.chain().setHorizontalRule().run()).toBe(true);

    const json = current.getJSON();

    expect(json.content?.map((block) => block.type)).toContain(
      "horizontalRule",
    );
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });
});

const MIXED = doc(
  TITLE,
  paragraph("Intro"),
  { type: "horizontalRule" },
  callout("info", paragraph("Info"), paragraph(), {
    type: "bulletList",
    content: [{ type: "listItem", content: [paragraph("Point")] }],
  }),
  callout("warning", paragraph("Careful")),
  { type: "horizontalRule" },
  paragraph("End"),
);

describe("разделитель и callout: статичный рендер", () => {
  it("HTML до маунта совпадает с HTML редактора", () => {
    const extensions = getDocumentExtensions("");
    const current = createEditor(MIXED);
    const container = document.createElement("div");

    container.innerHTML = renderToStaticMarkup(
      <StaticDocumentContent
        content={MIXED}
        extensions={extensions}
        editedLabel=""
        hasPlaceholders={false}
      />,
    );

    const staticHtml = container.querySelector(".document-content")?.innerHTML;

    expect(staticHtml).toBe(current.getHTML());
    expect(staticHtml).toContain("<hr>");
    expect(staticHtml).toContain(
      `<aside ${attribute("data-type", "callout")} ${attribute("role", "note")} ${attribute("data-variant", "warning")}>`,
    );
  });
});

describe("разделитель и callout: режим чтения", () => {
  it("viewer видит оба блока до и после маунта, изменить их не может", async () => {
    const { DocumentWorkspace } =
      await import("../components/document-workspace/document-workspace");
    const workspace = (
      <DocumentWorkspace
        title="Title"
        editedLabel=""
        createdLabel="Created 14 Sep"
        content={MIXED}
        isEditable={false}
      />
    );
    const container = document.createElement("div");

    container.innerHTML = renderToString(workspace);
    document.body.append(container);

    expect(container.querySelectorAll("hr")).toHaveLength(2);
    expect(within(container).getAllByRole("note")).toHaveLength(2);

    const consoleError = vi.spyOn(console, "error");
    const root = await act(() => hydrateRoot(container, workspace));
    const textbox = await within(container).findByRole("textbox", {
      name: "Document text",
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(textbox).toHaveAttribute("contenteditable", "false");
    expect(textbox.querySelectorAll("hr")).toHaveLength(2);
    expect(
      Array.from(within(textbox).getAllByRole("note"), (note) =>
        note.getAttribute("data-variant"),
      ),
    ).toEqual(["info", "warning"]);

    const textboxEditor = (textbox as HTMLElement & { editor: Editor }).editor;

    expect(textboxEditor.isEditable).toBe(false);

    act(() => {
      root.unmount();
    });
    container.remove();
    consoleError.mockRestore();
  });
});
