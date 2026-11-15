import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  encodeCollaborationState,
} from "@shared/index";
import { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { getDocumentExtensions } from "../extensions/extensions";
import { getCommentAnchor } from "./get-comment-anchor.helper";
import {
  CommentDetachedReason,
  resolveCommentAnchor,
} from "./resolve-comment-anchor.helper";

const CONTENT = documentContentValidationSchema.parse({
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Title" }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "Hello brave world" }],
    },
    { type: "paragraph" },
  ],
});

const editors: Editor[] = [];

const create = (isCollaborative = true): Editor => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  documentContentToYXmlFragment(
    CONTENT,
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: getDocumentExtensions("", {
      isEditable: true,
      collaboration: isCollaborative ? { document: doc } : null,
    }),
  });

  editors.push(editor);

  return editor;
};

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.destroy();
  }
});

const select = (editor: Editor, value: string): void => {
  let from = -1;

  editor.state.doc.descendants((node, at) => {
    if (from === -1 && node.isText && node.text?.includes(value)) {
      from = at + (node.text?.indexOf(value) ?? 0);
    }
  });
  editor.commands.setTextSelection({ from, to: from + value.length });
};

describe("resolveCommentAnchor", () => {
  it("gives the place getCommentAnchor was made from", () => {
    const editor = create();

    select(editor, "brave");

    const made = getCommentAnchor(editor);
    const { from, to } = editor.state.selection;

    expect(made).not.toBeNull();
    expect(
      resolveCommentAnchor(
        editor.state,
        made?.anchor ?? { start: "", end: "" },
      ),
    ).toEqual({
      status: "attached",
      from,
      to,
    });
  });

  it("is unavailable for an anchor that does not decode", () => {
    const editor = create();

    expect(
      resolveCommentAnchor(editor.state, { start: "!!!", end: "AAAA" }),
    ).toEqual({
      status: "detached",
      reason: CommentDetachedReason.UNAVAILABLE,
    });
    expect(
      resolveCommentAnchor(editor.state, {
        start: encodeCollaborationState(new Uint8Array([1, 2, 3])),
        end: encodeCollaborationState(new Uint8Array([1, 2, 3])),
      }),
    ).toEqual({
      status: "detached",
      reason: CommentDetachedReason.UNAVAILABLE,
    });
  });

  it("is deleted when both ends are placed with nothing between", () => {
    const editor = create();

    select(editor, "brave");

    const made = getCommentAnchor(editor);

    editor.commands.deleteSelection();

    expect(
      resolveCommentAnchor(
        editor.state,
        made?.anchor ?? { start: "", end: "" },
      ),
    ).toEqual({
      status: "detached",
      reason: CommentDetachedReason.DELETED,
    });
  });

  it("is null for an editor without the Yjs binding", () => {
    const editor = create(false);

    expect(
      resolveCommentAnchor(editor.state, { start: "AAAA", end: "AAAA" }),
    ).toBeNull();
  });
});
