"use client";
import { Node } from "@tiptap/pm/model";
import {
  type Editor,
  generateText,
  getSchema,
  type JSONContent,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import { type FC, type ReactNode, useEffect, useState } from "react";
import {
  getDocumentExtensions,
  setEditedLabel,
} from "../../extensions/extensions";
import {
  addTrailingParagraph,
  countWords,
  isDocumentBlank,
} from "../../helpers/helpers";
import { DocumentBody } from "../document-body/document-body";
import { EditorStatusBar } from "../editor-status-bar/editor-status-bar";
import { FormattingToolbar } from "../formatting-toolbar/formatting-toolbar";
import { SlashMenu } from "../slash-menu/slash-menu";
import { cn } from "~/libs/helpers/helpers";

type DocumentSummary = {
  // The first block's text when it is a heading: what the article is called.
  heading: string | null;
  wordCount: number;
  // Nothing written yet: only empty lines (see isDocumentBlank).
  isBlank: boolean;
};

type Properties = {
  // What the article is called while its first heading is empty.
  title: string;
  editedLabel: string;
  createdLabel: string;
  content: JSONContent;
  // false for a viewer (ADR-0008): the text cannot be changed, there is no
  // formatting toolbar and no "Untitled" / "Start writing" hints.
  isEditable?: boolean;
  // Put the caret at the start of the text once the editor exists: a new
  // document starts in its title.
  autofocus?: boolean;
  // Told the article's name (its first heading, null while empty) on every
  // edit. The new document's name shows outside this component too, in the
  // top bar and the sidebar.
  onHeadingChange?: (heading: string | null) => void;
  // Told about every edit to the text, with the editor: the page's autosave.
  onEdit?: (editor: Editor) => void;
  // What the column offers under a blank document, given the editor (null
  // before mount): the new document's templates. While it shows, the
  // formatting toolbar is inert, since there is no text to format yet.
  renderEmptyState?: (editor: Editor | null) => ReactNode;
  // Extra classes for the scrolling column around the text, merged over its
  // own: the new document's design sets it lower and spaces its title
  // differently.
  className?: string;
};

const getHeading = (document: Node): string | null => {
  const { firstChild } = document;
  const heading =
    firstChild?.type.name === "heading" ? firstChild.textContent.trim() : "";

  return heading === "" ? null : heading;
};

const getDocumentSummary = (editor: Editor): DocumentSummary => {
  return {
    heading: getHeading(editor.state.doc),
    wordCount: countWords(editor.getText()),
    isBlank: isDocumentBlank(editor.state.doc),
  };
};

// The editing part of the document page — toolbar, text and status bar —
// and the page's only client component. They share one Tiptap editor, so
// they live together under it. The editor is created after mount
// (immediatelyRender: false): the server renders the toolbar, the text as
// static HTML and the status bar without it, and the first client render
// matches, so hydration has nothing to disagree about. Saving is not done
// here: every edit is reported through onEdit.
//
// Read-only (isEditable false), ProseMirror drops contenteditable and
// Tiptap's Placeholder draws no hints (showOnlyWhenEditable); the static
// HTML before mount leaves them out too, and the server renders no toolbar,
// so the first frame is already the reader's page.
const DocumentWorkspace: FC<Properties> = ({
  title,
  editedLabel,
  createdLabel,
  content,
  isEditable = true,
  autofocus = false,
  onHeadingChange,
  onEdit,
  renderEmptyState,
  className,
}) => {
  // Access is read once, like the rest of the editor's setup: a change of
  // role reaches the page as a new key, so a new workspace (DocumentEditor).
  const [extensions] = useState(() => {
    return getDocumentExtensions(editedLabel, { isEditable });
  });
  // With the empty last line the editor would add on its first transaction,
  // for the editor and the static HTML alike (addTrailingParagraph).
  const documentContent = addTrailingParagraph(content);
  // Read off the JSON with the same schema, so the server render and the
  // first frame show what the editor will show once it exists.
  const [initialSummary] = useState((): DocumentSummary => {
    const document = Node.fromJSON(getSchema(extensions), documentContent);

    return {
      heading: getHeading(document),
      wordCount: countWords(generateText(documentContent, extensions)),
      isBlank: isDocumentBlank(document),
    };
  });
  const editor = useEditor({
    extensions,
    content: documentContent,
    editable: isEditable,
    immediatelyRender: false,
    autofocus: autofocus ? "start" : false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Document text",
        ...(isEditable ? {} : { "aria-readonly": "true" }),
        class: "document-content",
      },
    },
    onUpdate: ({ editor: updated }) => {
      onHeadingChange?.(getHeading(updated.state.doc));
      onEdit?.(updated);
    },
  });
  // The label is drawn inside the editor, which took the first one when it
  // was created; a later one (a save in this tab) is handed to it.
  useEffect(() => {
    if (editor !== null) {
      setEditedLabel(editor, editedLabel);
    }
  }, [editor, editedLabel]);
  // useEditor reads `editable` once, when it creates the editor; access
  // that changes afterwards reaches it here.
  useEffect(() => {
    if (editor !== null && editor.isEditable !== isEditable) {
      editor.setEditable(isEditable);
    }
  }, [editor, isEditable]);
  // Reads the `editor` variable rather than the snapshot's, for the reason
  // given in FormattingToolbar: the snapshot lags one transaction behind a
  // newly created editor.
  const summary =
    useEditorState({
      editor,
      selector: () => {
        return editor === null ? null : getDocumentSummary(editor);
      },
    }) ?? initialSummary;
  const hasEmptyState = renderEmptyState !== undefined && summary.isBlank;

  return (
    <>
      {isEditable && (
        <FormattingToolbar
          editor={hasEmptyState ? null : editor}
          isInert={hasEmptyState}
        />
      )}
      <div
        className={cn(
          "flex min-h-0 flex-1 justify-center overflow-y-auto px-5 pt-11 pb-10",
          className,
        )}
      >
        <div className="w-full max-w-[640px]">
          <DocumentBody
            editor={editor}
            name={summary.heading ?? title}
            editedLabel={editedLabel}
            content={documentContent}
            extensions={extensions}
            hasPlaceholders={isEditable}
          />
          {isEditable && editor !== null && <SlashMenu editor={editor} />}
          {hasEmptyState && renderEmptyState(editor)}
        </div>
      </div>
      <EditorStatusBar
        wordCount={summary.wordCount}
        createdLabel={createdLabel}
      />
    </>
  );
};

export { DocumentWorkspace };
