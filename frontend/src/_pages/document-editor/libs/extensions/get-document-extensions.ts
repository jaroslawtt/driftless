import { TaskList } from "@tiptap/extension-list";
import { type Extensions } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { getLinkHref } from "../helpers/helpers";
import { ChecklistItem } from "./checklist-item.extension";
import { EditedLabel } from "./edited-label.extension";

// The editor's schema and behaviour for one document. StarterKit brings the
// headings, lists, quote, bold, italic, underline, link and undo history;
// the blocks the design has no style for (code, code block, rule) are off,
// so no shortcut or pasted HTML can produce them. The link extension refuses
// any scheme but http(s) and mailto — for pasted and autolinked text as well
// as for the toolbar's field — and does not follow a link on click, since
// clicking is how the caret gets into it.
const getDocumentExtensions = (editedLabel: string): Extensions => {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
      horizontalRule: false,
      link: {
        openOnClick: false,
        defaultProtocol: "https",
        isAllowedUri: (url) => getLinkHref(url) !== null,
      },
    }),
    TaskList,
    ChecklistItem,
    EditedLabel.configure({ label: editedLabel }),
  ];
};

export { getDocumentExtensions };
