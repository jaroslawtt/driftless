import { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import { getDocumentExtensions } from "../extensions/get-document-extensions";
import { getAttachmentInsertPosition } from "./get-attachment-insert-position.helper";

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.destroy();
  });
});

describe("getAttachmentInsertPosition", () => {
  it("never puts a block before the title, even for a drop at position 0", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: getDocumentExtensions("", { isEditable: true }),
      content: "<h1>Title</h1><p>Body</p>",
    });

    editors.push(editor);

    const titleEnd = editor.state.doc.child(0).nodeSize;

    expect(getAttachmentInsertPosition(editor.state.doc, 0).position).toBe(
      titleEnd,
    );
    expect(getAttachmentInsertPosition(editor.state.doc, 3).position).toBe(
      titleEnd,
    );
  });

  it("keeps position 0 when the first line is not a title", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: getDocumentExtensions("", { isEditable: true }),
      content: "<p>Body</p>",
    });

    editors.push(editor);

    expect(getAttachmentInsertPosition(editor.state.doc, 0).position).toBe(0);
  });
});
