import {
  COLLABORATION_FRAGMENT_NAME,
  documentCommentAnchorValidationSchema,
  documentCommentQuoteValidationSchema,
  documentContentToYXmlFragment,
} from "@shared/index";
import { Editor } from "@tiptap/react";
import {
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { getDocumentExtensions } from "../extensions/extensions";
import { getCommentAnchor } from "./get-comment-anchor.helper";

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "The title" }],
    },
    paragraph("First paragraph"),
    paragraph("Second paragraph"),
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph("Cell text")],
            },
          ],
        },
      ],
    },
  ],
};

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

type Content = Parameters<typeof documentContentToYXmlFragment>[0];

const createEditor = async (content: unknown = CONTENT): Promise<Editor> => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  documentContentToYXmlFragment(
    content as Content,
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: getDocumentExtensions("", {
      isEditable: true,
      collaboration: { document: doc, presence: null },
    }),
  });

  cleanups.push(() => {
    editor.destroy();
    element.remove();
  });
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

  return editor;
};

// The ProseMirror range of `text` inside the editor's document.
const findRange = (
  editor: Editor,
  text: string,
): { from: number; to: number } => {
  let found: { from: number; to: number } | null = null;

  editor.state.doc.descendants((node, position) => {
    const index = node.isText ? (node.text?.indexOf(text) ?? -1) : -1;

    if (found === null && index >= 0) {
      found = { from: position + index, to: position + index + text.length };
    }
  });

  if (found === null) {
    throw new Error(`no ${text}`);
  }

  return found;
};

const select = (editor: Editor, from: number, to: number): void => {
  editor.commands.setTextSelection({ from, to });
};

describe("getCommentAnchor", () => {
  it("anchors a selection inside a paragraph", async () => {
    const editor = await createEditor();
    const { from, to } = findRange(editor, "paragraph");

    select(editor, from, to);

    const result = getCommentAnchor(editor);

    expect(result?.quote).toBe("paragraph");
    expect(
      documentCommentAnchorValidationSchema.safeParse(result?.anchor).success,
    ).toBe(true);
  });

  it("gives positions that decode back to the selection", async () => {
    const editor = await createEditor();
    const { from, to } = findRange(editor, "First");

    select(editor, from, to);

    const result = getCommentAnchor(editor);
    const sync = ySyncPluginKey.getState(editor.state) as {
      doc: Y.Doc;
      type: Y.XmlFragment;
      binding: { mapping: never };
    };
    const read = (value: string | undefined): number | null => {
      const relative = Y.decodeRelativePosition(
        Uint8Array.from(Buffer.from(value ?? "", "base64")),
      );

      return relativePositionToAbsolutePosition(
        sync.doc,
        sync.type,
        relative,
        sync.binding.mapping,
      );
    };

    expect(read(result?.anchor.start)).toBe(from);
    expect(read(result?.anchor.end)).toBe(to);
  });

  it("joins a selection across two paragraphs on one line", async () => {
    const editor = await createEditor();
    const first = findRange(editor, "paragraph");
    const second = findRange(editor, "Second");

    select(editor, first.from, second.to);

    expect(getCommentAnchor(editor)?.quote).toBe("paragraph Second");
  });

  it("anchors a selection in a table cell", async () => {
    const editor = await createEditor();
    const { from, to } = findRange(editor, "Cell");

    select(editor, from, to);

    expect(getCommentAnchor(editor)?.quote).toBe("Cell");
  });

  it("is null for an empty selection", async () => {
    const editor = await createEditor();
    const { from } = findRange(editor, "First");

    select(editor, from, from);

    expect(getCommentAnchor(editor)).toBeNull();
  });

  it("is null in the document's title, and when the range reaches it", async () => {
    const editor = await createEditor();
    const title = findRange(editor, "title");
    const body = findRange(editor, "First");

    select(editor, title.from, title.to);
    expect(getCommentAnchor(editor)).toBeNull();

    select(editor, title.from, body.to);
    expect(getCommentAnchor(editor)).toBeNull();
  });

  it("cuts a long quote on a grapheme to 200 code points with an ellipsis", async () => {
    const family = "👨‍👩‍👧";
    const text = `${"a".repeat(197)}${family}${"b".repeat(50)}`;
    const editor = await createEditor({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "T" }],
        },
        paragraph(text),
      ],
    });
    const { from, to } = findRange(editor, text);

    select(editor, from, to);

    const quote = getCommentAnchor(editor)?.quote ?? "";

    expect(Array.from(quote).length).toBeLessThanOrEqual(200);
    expect(quote).toBe(`${"a".repeat(197)}…`);
    expect(documentCommentQuoteValidationSchema.safeParse(quote).success).toBe(
      true,
    );
  });

  it("is null for an editor without the Yjs binding", () => {
    const editor = new Editor({
      extensions: getDocumentExtensions("", { isEditable: true }),
      content: CONTENT,
    });

    cleanups.push(() => {
      editor.destroy();
    });
    select(editor, 14, 18);

    expect(getCommentAnchor(editor)).toBeNull();
  });
});
