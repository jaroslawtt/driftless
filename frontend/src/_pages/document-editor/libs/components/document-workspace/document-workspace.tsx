"use client";
import {
  type Editor,
  generateText,
  type JSONContent,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import { type FC, useState } from "react";
import { getDocumentExtensions } from "../../extensions/extensions";
import { countWords } from "../../helpers/helpers";
import { DocumentBody } from "../document-body/document-body";
import { EditorStatusBar } from "../editor-status-bar/editor-status-bar";
import { FormattingToolbar } from "../formatting-toolbar/formatting-toolbar";

type DocumentSummary = {
  // The first block's text when it is a heading: what the article is called.
  heading: string | null;
  wordCount: number;
};

type Properties = {
  title: string;
  editedLabel: string;
  createdLabel: string;
  content: JSONContent;
};

const getDocumentSummary = (editor: Editor): DocumentSummary => {
  const { firstChild } = editor.state.doc;
  const heading =
    firstChild?.type.name === "heading" ? firstChild.textContent.trim() : "";

  return {
    heading: heading === "" ? null : heading,
    wordCount: countWords(editor.getText()),
  };
};

// The editing part of the document page — toolbar, text and status bar —
// and the page's only client component. They share one Tiptap editor, so
// they live together under it. The editor is created after mount
// (immediatelyRender: false): the server renders the toolbar, the text as
// static HTML and the status bar without it, and the first client render
// matches, so hydration has nothing to disagree about. Nothing is saved; a
// reload starts from `content` again.
const DocumentWorkspace: FC<Properties> = ({
  title,
  editedLabel,
  createdLabel,
  content,
}) => {
  const [extensions] = useState(() => getDocumentExtensions(editedLabel));
  // Counted from the JSON with the same schema, so the server render and the
  // first frame show the number the editor will show once it exists.
  const [initialWordCount] = useState(() =>
    countWords(generateText(content, extensions)),
  );
  const editor = useEditor({
    extensions,
    content,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Document text",
        class: "document-content",
      },
    },
  });
  // Reads the `editor` variable rather than the snapshot's, for the reason
  // given in FormattingToolbar: the snapshot lags one transaction behind a
  // newly created editor.
  const summary = useEditorState({
    editor,
    selector: () => {
      return editor === null ? null : getDocumentSummary(editor);
    },
  });

  return (
    <>
      <FormattingToolbar editor={editor} />
      <div className="flex min-h-0 flex-1 justify-center overflow-y-auto px-5 pt-11 pb-10">
        <DocumentBody
          editor={editor}
          name={summary?.heading ?? title}
          editedLabel={editedLabel}
          content={content}
          extensions={extensions}
        />
      </div>
      <EditorStatusBar
        wordCount={summary?.wordCount ?? initialWordCount}
        createdLabel={createdLabel}
      />
    </>
  );
};

export { DocumentWorkspace };
