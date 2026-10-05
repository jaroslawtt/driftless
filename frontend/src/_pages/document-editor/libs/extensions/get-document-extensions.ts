import { TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { getBlockPlaceholder } from "../helpers/helpers";
import { BlankDocumentTitle } from "./blank-document-title.extension";
import { Callout } from "./callout.extension";
import { ChecklistItem } from "./checklist-item.extension";
import { DividerInputGuard } from "./divider-input-guard.extension";
import { DocumentCodeBlock } from "./document-code-block.extension";
import { DocumentHighlight } from "./document-highlight.extension";
import { DocumentLink } from "./document-link.extension";
import { DocumentOrderedList } from "./document-ordered-list.extension";
import {
  DocumentTable,
  DocumentTableCell,
  DocumentTableHeader,
  DocumentTableRow,
} from "./document-table.extension";
import { DocumentTextAlign } from "./document-text-align.extension";
import { DocumentTitleDelete } from "./document-title-delete.extension";
import { DocumentTitleEnter } from "./document-title-enter.extension";
import { EditedLabel } from "./edited-label.extension";
import { SlashMenu } from "./slash-menu.extension";

// The editor's schema and behaviour for one document. StarterKit brings the
// headings, lists, quote, divider (horizontal rule), bold, italic,
// underline, code in a line of text and undo history. Its code block is
// off: DocumentCodeBlock replaces it, with lowlight's highlighting and the
// language kept to the list the documents API accepts (ADR-0009,
// decision 5). Callout is our own node. DocumentTable and its cells are
// Tiptap's table with paragraphs only in a cell and the cell attributes
// kept to what the API stores (ADR-0009, decision 7). StarterKit's own link is off too:
// DocumentLink replaces it, with the href checks and the fixed target and rel
// described there. So is its numbered list: DocumentOrderedList reads a
// pasted list's start and style the way the documents API accepts them.
//
// Placeholder marks every empty top-level line with its hint
// (getBlockPlaceholder), not only the one under the caret: a new document
// shows "Untitled" and "Start writing" together while the caret is in the
// title. globals.css draws the hint for the title and the line under it.
// BlankDocumentTitle keeps a blank document's first line a title, so the
// hint is there after select-all and delete too. DocumentTitleEnter keeps
// the title the first line when Enter is pressed at its start, and
// DocumentTitleDelete when Backspace, Delete or cut removes a selection
// that starts there.
//
// The controls that change the document live only in an editable one:
// isEditable adds the "/" menu (SlashMenu). They add no node or mark, so
// the schema, the static render and the plain text are the same either way;
// a viewer's editor (ADR-0008) and the server's render leave it out. The
// code block's language picker is drawn by its node view, which asks
// editor.isEditable itself and shows a reader the language's name instead.
const getDocumentExtensions = (
  editedLabel: string,
  { isEditable = false }: { isEditable?: boolean } = {},
): Extensions => {
  const editingExtensions = isEditable ? [SlashMenu] : [];

  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // Code is not for machine translation (the static render draws the
      // same attribute through this renderHTML).
      code: { HTMLAttributes: { translate: "no" } },
      codeBlock: false,
      link: false,
      orderedList: false,
    }),
    DocumentLink,
    DocumentHighlight,
    DocumentTextAlign,
    DocumentOrderedList,
    TaskList,
    ChecklistItem,
    DocumentCodeBlock,
    Callout,
    DocumentTable,
    DocumentTableRow,
    DocumentTableHeader,
    DocumentTableCell,
    DividerInputGuard,
    EditedLabel.configure({ label: editedLabel }),
    Placeholder.configure({
      placeholder: ({ node }) => getBlockPlaceholder(node),
      showOnlyCurrent: false,
    }),
    BlankDocumentTitle,
    DocumentTitleEnter,
    DocumentTitleDelete,
    ...editingExtensions,
  ];
};

export { getDocumentExtensions };
