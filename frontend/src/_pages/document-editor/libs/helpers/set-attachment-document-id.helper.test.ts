import { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import { getDocumentExtensions } from "../extensions/get-document-extensions";
import { setAttachmentDocumentId } from "./set-attachment-document-id.helper";

const DOCUMENT_ID = "11111111-2222-4333-8444-555555555555";
const IMAGE_ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => {
    editor.destroy();
  });
});

describe("setAttachmentDocumentId", () => {
  it("serves images drawn after it from the document, though the editor was made without one", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: getDocumentExtensions("", { isEditable: true }),
      content: "<p>x</p>",
    });

    editors.push(editor);
    editor.commands.insertContent({
      type: "image",
      attrs: { attachmentId: IMAGE_ID, alt: "before" },
    });

    expect(editor.view.dom.querySelector("img")).toBeNull();

    setAttachmentDocumentId(editor, DOCUMENT_ID);
    editor.commands.insertContent({
      type: "image",
      attrs: { attachmentId: IMAGE_ID, alt: "after" },
    });

    expect(editor.view.dom.querySelector("img")?.getAttribute("src")).toBe(
      `/api/documents/${DOCUMENT_ID}/attachments/${IMAGE_ID}`,
    );
  });
});
