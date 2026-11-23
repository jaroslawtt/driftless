import { Slice } from "@tiptap/pm/model";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type AttachmentUploadController,
  getAttachmentUploadStorage,
} from "../helpers/get-attachment-upload-storage.helper";
import { getInsertItems, runInsertItem } from "../helpers/helpers";
import { getDocumentExtensions } from "./get-document-extensions";

// The insert entries, the drop and the paste of files (ADR-0022,
// decision 9): they exist only in an editor with an uploader, and a viewer's
// editor has neither the entries nor the handlers.

const TITLE = {
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text: "Plan" }],
} satisfies JSONContent;

const paragraph = (text: string): JSONContent => {
  return { type: "paragraph", content: [{ type: "text", text }] };
};

const CELL = {
  type: "tableCell",
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [paragraph("cell")],
} satisfies JSONContent;

const CONTENT = {
  type: "doc",
  content: [
    TITLE,
    paragraph("Body"),
    {
      type: "table",
      content: [{ type: "tableRow", content: [CELL] }],
    },
    {
      type: "callout",
      attrs: { variant: "info" },
      content: [paragraph("note")],
    },
    { type: "codeBlock", attrs: { language: "plaintext" } },
    paragraph("Tail"),
  ],
} satisfies JSONContent;

const editors: Editor[] = [];

const createEditor = (isEditable: boolean): Editor => {
  const editor = new Editor({
    element: document.createElement("div"),
    editable: isEditable,
    extensions: getDocumentExtensions("", {
      isEditable,
      attachmentSource: { kind: "document", documentId: "d" },
    }),
    content: CONTENT,
  });

  editors.push(editor);

  return editor;
};

const createController = (): AttachmentUploadController => {
  return {
    pick: vi.fn(),
    addFiles: vi.fn(),
    handleSlice: vi.fn(() => false),
    forgetCutId: vi.fn(),
  };
};

const setController = (
  editor: Editor,
  controller: AttachmentUploadController | null,
): void => {
  const storage = getAttachmentUploadStorage(editor);

  if (storage !== null) {
    storage.controller = controller;
  }
};

const getIds = (editor: Editor): string[] => {
  return getInsertItems(editor, "").map((item) => item.id);
};

// The first position inside the text of the first node with `text`.
const findText = (editor: Editor, text: string): number => {
  let found = -1;

  editor.state.doc.descendants((node, position) => {
    if (found === -1 && node.isText && node.text === text) {
      found = position + 1;
    }
  });

  return found;
};

beforeAll(() => {
  // jsdom has no layout; ProseMirror asks where a drop landed.
  document.elementFromPoint = (): Element | null => null;
});

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.destroy();
  });
});

describe("the Image and File entries", () => {
  it("apply in a paragraph of an editor with an uploader", () => {
    const editor = createEditor(true);

    setController(editor, createController());
    editor.commands.setTextSelection(findText(editor, "Body"));

    expect(getIds(editor)).toEqual(expect.arrayContaining(["image", "file"]));
  });

  it("do not apply without an uploader (a viewer's editor has none)", () => {
    const viewer = createEditor(false);
    const editable = createEditor(true);

    editable.commands.setTextSelection(findText(editable, "Body"));

    expect(getAttachmentUploadStorage(viewer)).toBeNull();
    expect(getIds(viewer)).not.toContain("image");
    expect(getIds(editable)).not.toContain("file");
  });

  it.each([
    ["the title", "Plan"],
    ["a table cell", "cell"],
    ["a callout", "note"],
  ])("do not apply in %s", (_name, text) => {
    const editor = createEditor(true);

    setController(editor, createController());
    editor.commands.setTextSelection(findText(editor, text));

    expect(getIds(editor)).not.toContain("image");
    expect(getIds(editor)).not.toContain("file");
  });

  it("do not apply in a code block", () => {
    const editor = createEditor(true);
    let position = -1;

    setController(editor, createController());
    editor.state.doc.descendants((node, nodePosition) => {
      if (node.type.name === "codeBlock") {
        position = nodePosition + 1;
      }
    });
    editor.commands.setTextSelection(position);

    expect(getIds(editor)).not.toContain("image");
  });

  it("open the picker once when run, never when only asked", () => {
    const editor = createEditor(true);
    const controller = createController();

    setController(editor, controller);
    editor.commands.setTextSelection(findText(editor, "Body"));
    // Asking whether the entries apply must not open a picker.
    getInsertItems(editor, "");
    getInsertItems(editor, "image");

    expect(controller.pick).not.toHaveBeenCalled();

    const image = getInsertItems(editor, "image")[0];

    expect(image).toBeDefined();

    if (image !== undefined) {
      runInsertItem(editor, image);
    }

    expect(controller.pick).toHaveBeenCalledTimes(1);
    expect(controller.pick).toHaveBeenCalledWith("image");
  });
});

describe("drop and paste", () => {
  const fakeFile = new File(["abc"], "a.png", { type: "image/png" });

  const paste = (editor: Editor, html: string, files: File[]): boolean => {
    const preventDefault = vi.fn();
    const event = {
      clipboardData: {
        files,
        getData: (type: string) => (type === "text/html" ? html : ""),
      },
      preventDefault,
    } as unknown as ClipboardEvent;

    return (
      editor.view.someProp("handlePaste", (handler) =>
        handler(editor.view, event, Slice.empty),
      ) ?? false
    );
  };

  it("hands a pasted file to the uploader and stops the browser", () => {
    const editor = createEditor(true);
    const controller = createController();

    setController(editor, controller);

    expect(paste(editor, "", [fakeFile])).toBe(true);
    expect(controller.addFiles).toHaveBeenCalledWith([fakeFile], null);
  });

  it("ignores the picture a spreadsheet adds beside its table", () => {
    const editor = createEditor(true);
    const controller = createController();

    setController(editor, controller);

    expect(
      paste(editor, "<table><tr><td>1</td></tr></table>", [fakeFile]),
    ).toBe(false);
    expect(controller.addFiles).not.toHaveBeenCalled();
  });

  it("hands a dropped file to the uploader, but not a block moved inside the text", () => {
    const editor = createEditor(true);
    const controller = createController();

    setController(editor, controller);

    const drop = (moved: boolean): boolean => {
      const event = {
        dataTransfer: { files: [fakeFile] },
        clientX: 0,
        clientY: 0,
        preventDefault: vi.fn(),
      } as unknown as DragEvent;

      return (
        editor.view.someProp("handleDrop", (handler) =>
          handler(editor.view, event, Slice.empty, moved),
        ) ?? false
      );
    };

    expect(drop(true)).toBe(false);
    expect(controller.addFiles).not.toHaveBeenCalled();
    expect(drop(false)).toBe(true);
    expect(controller.addFiles).toHaveBeenCalledTimes(1);
  });

  it("leaves the paste alone when nobody uploads", () => {
    const editor = createEditor(true);

    expect(paste(editor, "", [fakeFile])).toBe(false);
  });
});
