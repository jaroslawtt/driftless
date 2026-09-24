import { type Editor, EditorContent } from "@tiptap/react";
import { type FC } from "react";

type Properties = {
  editor: Editor | null;
  title: string;
};

// The page's column of text. The editable surface inside is ProseMirror's;
// its blocks are styled by the .document-content rules in globals.css, which
// carry the values of the static page from ticket documents/03. Until the
// editor mounts the column is empty.
const DocumentBody: FC<Properties> = ({ editor, title }) => {
  return (
    <article aria-label={title} className="w-full max-w-[640px]">
      <EditorContent editor={editor} />
    </article>
  );
};

export { DocumentBody };
