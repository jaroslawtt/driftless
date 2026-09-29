import { TEXT_ALIGNMENTS } from "@shared/index";
import { TaskList } from "@tiptap/extension-list";
import { TextAlign } from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extensions";
import { type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { getBlockPlaceholder } from "../helpers/helpers";
import { BlankDocumentTitle } from "./blank-document-title.extension";
import { ChecklistItem } from "./checklist-item.extension";
import { DocumentHighlight } from "./document-highlight.extension";
import { DocumentLink } from "./document-link.extension";
import { DocumentOrderedList } from "./document-ordered-list.extension";
import { EditedLabel } from "./edited-label.extension";
import { SlashMenu } from "./slash-menu.extension";

// The editor's schema and behaviour for one document. StarterKit brings the
// headings, lists, quote, bold, italic, underline and undo history; the
// blocks the design has no style for (code, code block, rule) are off, so no
// shortcut or pasted HTML can produce them. StarterKit's own link is off too:
// DocumentLink replaces it, with the href checks and the fixed target and rel
// described there. So is its numbered list: DocumentOrderedList reads a
// pasted list's start and style the way the documents API accepts them.
//
// Placeholder marks every empty top-level line with its hint
// (getBlockPlaceholder), not only the one under the caret: a new document
// shows "Untitled" and "Start writing" together while the caret is in the
// title. globals.css draws the hint for the title and the line under it.
// BlankDocumentTitle keeps a blank document's first line a title, so the
// hint is there after select-all and delete too.
//
// The controls that change the document live only in an editable one:
// isEditable adds the "/" menu (SlashMenu). They add no node or mark, so
// the schema, the static render and the plain text are the same either way;
// a viewer's editor (ADR-0008) and the server's render leave it out.
const getDocumentExtensions = (
  editedLabel: string,
  { isEditable = false }: { isEditable?: boolean } = {},
): Extensions => {
  const editingExtensions = isEditable ? [SlashMenu] : [];

  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
      horizontalRule: false,
      link: false,
      orderedList: false,
    }),
    DocumentLink,
    DocumentHighlight,
    // Paragraphs and headings, wherever they are (lists, quotes too). No
    // "justify": neither the toolbar nor the documents API offers it, and a
    // pasted one is no alignment (ADR-0009, decision 3).
    TextAlign.configure({
      types: ["heading", "paragraph"],
      alignments: [...TEXT_ALIGNMENTS],
    }),
    DocumentOrderedList,
    TaskList,
    ChecklistItem,
    EditedLabel.configure({ label: editedLabel }),
    Placeholder.configure({
      placeholder: ({ node }) => getBlockPlaceholder(node),
      showOnlyCurrent: false,
    }),
    BlankDocumentTitle,
    ...editingExtensions,
  ];
};

export { getDocumentExtensions };
