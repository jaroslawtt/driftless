import {
  type Editor,
  EditorContent,
  type Extensions,
  type JSONContent,
} from "@tiptap/react";
import { type FC, useId } from "react";
import { StaticDocumentContent } from "../static-document-content/static-document-content";

type Properties = {
  editor: Editor | null;
  // The article's name: the document's title as it currently reads.
  name: string;
  editedLabel: string;
  content: JSONContent;
  extensions: Extensions;
  // Whether empty lines show their hints before the editor mounts: not for
  // a viewer, whose editor shows none either.
  hasPlaceholders: boolean;
};

// The page's column of text. Until the editor exists (it is created after
// mount) the column shows the document as static HTML with the same styles;
// then ProseMirror's editable surface takes its place. The blocks are styled
// by the .document-content rules in globals.css.
//
// "Edited 2 minutes ago" is drawn under the title but hidden from assistive
// technology there, inside the text field; the article carries it as its
// description instead.
const DocumentBody: FC<Properties> = ({
  editor,
  name,
  editedLabel,
  content,
  extensions,
  hasPlaceholders,
}) => {
  const descriptionId = useId();
  // A new document has no "Edited …" line, so nothing to describe it with.
  const hasDescription = editedLabel !== "";

  return (
    <article
      aria-label={name}
      aria-describedby={hasDescription ? descriptionId : undefined}
      className="w-full max-w-[640px]"
    >
      {hasDescription && (
        <p id={descriptionId} className="sr-only">
          {editedLabel}
        </p>
      )}
      {editor === null ? (
        <StaticDocumentContent
          content={content}
          extensions={extensions}
          editedLabel={editedLabel}
          hasPlaceholders={hasPlaceholders}
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </article>
  );
};

export { DocumentBody };
