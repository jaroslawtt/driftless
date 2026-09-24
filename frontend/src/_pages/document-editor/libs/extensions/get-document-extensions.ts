import { TaskList } from "@tiptap/extension-list";
import { type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { ChecklistItem } from "./checklist-item.extension";
import { DocumentLink } from "./document-link.extension";
import { EditedLabel } from "./edited-label.extension";

// The editor's schema and behaviour for one document. StarterKit brings the
// headings, lists, quote, bold, italic, underline and undo history; the
// blocks the design has no style for (code, code block, rule) are off, so no
// shortcut or pasted HTML can produce them. StarterKit's own link is off too:
// DocumentLink replaces it, with the href checks and the fixed target and rel
// described there.
const getDocumentExtensions = (editedLabel: string): Extensions => {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
      horizontalRule: false,
      link: false,
    }),
    DocumentLink,
    TaskList,
    ChecklistItem,
    EditedLabel.configure({ label: editedLabel }),
  ];
};

export { getDocumentExtensions };
