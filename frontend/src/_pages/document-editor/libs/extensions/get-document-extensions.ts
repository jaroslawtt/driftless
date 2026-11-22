import {
  COLLABORATION_FRAGMENT_NAME,
  type CollaborationUser,
} from "@shared/index";
import { Collaboration } from "@tiptap/extension-collaboration";
import { TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { type Awareness } from "y-protocols/awareness";
import { type Doc } from "yjs";
import { getBlockPlaceholder } from "../helpers/helpers";
import { type AttachmentSource } from "../types/types";
import { AttachmentUpload } from "./attachment-upload.extension";
import { BlankDocumentTitle } from "./blank-document-title.extension";
import { Callout } from "./callout.extension";
import { ChecklistItem } from "./checklist-item.extension";
import { CollaborationReadOnly } from "./collaboration-read-only.extension";
import { CollaborationTrailingNode } from "./collaboration-trailing-node.extension";
import { DividerInputGuard } from "./divider-input-guard.extension";
import { DocumentCodeBlock } from "./document-code-block.extension";
import { getDocumentCollaborationCaret } from "./document-collaboration-caret.extension";
import { DocumentCommentAnchors } from "./document-comment-anchors.extension";
import { DocumentFile } from "./document-file.extension";
import { DocumentHighlight } from "./document-highlight.extension";
import { DocumentImage } from "./document-image.extension";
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
// isEditable adds the "/" menu (SlashMenu) and the drop and paste of files
// (AttachmentUpload, ADR-0022). They add no node or mark, so
// the schema, the static render and the plain text are the same either way;
// a viewer's editor (ADR-0008) and the server's render leave it out. The
// code block's language picker is drawn by its node view, which asks
// editor.isEditable itself and shows a reader the language's name instead.
//
// `collaboration` binds the editor to a Y.Doc (ADR-0010, decision 1): the
// Collaboration extension over its COLLABORATION_FRAGMENT_NAME fragment,
// with Yjs's undo (Mod-z, Mod-y, Shift-Mod-z: only this client's changes)
// in place of StarterKit's undoRedo, and CollaborationTrailingNode in place
// of its trailingNode (decision 13), and CollaborationReadOnly, which keeps
// a read-only editor from writing to the Y.Doc. With `presence` (the
// page's, ADR-0010, decision 14) it also draws everyone else's caret and
// selection and sends this editor's own, a viewer's too
// (DocumentCollaborationCaret). DocumentCommentAnchors draws the comment
// threads' anchors as decorations (a viewer's editor too; ADR-0019). It adds no node or mark either: the static
// render and the summary use the list without it.
const getDocumentExtensions = (
  editedLabel: string,
  {
    isEditable = false,
    collaboration = null,
    attachmentSource = null,
    isImageEager = false,
  }: {
    isEditable?: boolean;
    // Pictures load at once, not lazily: the print page (ADR-0025,
    // decision 3).
    isImageEager?: boolean;
    // Where the page's attachments are served from, for the address of
    // image and file nodes (ADR-0022, decision 3; ADR-0029, decision 5): a
    // document or a published page. Without it they read "File unavailable".
    attachmentSource?: AttachmentSource | null;
    collaboration?: null | {
      document: Doc;
      presence?: null | { awareness: Awareness; user: CollaborationUser };
    };
  } = {},
): Extensions => {
  const editingExtensions = isEditable ? [SlashMenu, AttachmentUpload] : [];
  const collaborationExtensions =
    collaboration === null
      ? []
      : [
          Collaboration.configure({
            document: collaboration.document,
            field: COLLABORATION_FRAGMENT_NAME,
          }),
          CollaborationTrailingNode,
          CollaborationReadOnly,
          DocumentCommentAnchors,
          ...(collaboration.presence
            ? [getDocumentCollaborationCaret(collaboration.presence)]
            : []),
        ];

  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // Code is not for machine translation (the static render draws the
      // same attribute through this renderHTML).
      code: { HTMLAttributes: { translate: "no" } },
      codeBlock: false,
      link: false,
      orderedList: false,
      ...(collaboration === null
        ? {}
        : { undoRedo: false, trailingNode: false }),
    }),
    DocumentLink,
    DocumentHighlight,
    DocumentTextAlign,
    DocumentOrderedList,
    TaskList,
    ChecklistItem,
    DocumentCodeBlock,
    Callout,
    DocumentImage.configure({
      source: attachmentSource,
      isEager: isImageEager,
    }),
    DocumentFile.configure({ source: attachmentSource }),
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
    ...collaborationExtensions,
  ];
};

export { getDocumentExtensions };
