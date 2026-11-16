import { type ChainedCommands } from "@tiptap/react";
import { type ComponentProps } from "react";
import { getAttachmentUploadStorage } from "../helpers/get-attachment-upload-storage.helper";
import { isAttachmentAllowed } from "../helpers/is-attachment-allowed.helper";
import { isDividerAllowed } from "../helpers/is-divider-allowed.helper";
import { isTableAllowed } from "../helpers/is-table-allowed.helper";
import { setCallout } from "../helpers/set-callout.helper";
import { type Icon } from "~/libs/components/components";

type InsertItemShape = {
  // Unique among the items: the option's id in the "/" menu is built on it.
  id: string;
  label: string;
  // Other words the "/" menu finds the item by, besides its label's.
  keywords: readonly string[];
  icon: ComponentProps<typeof Icon>["name"];
  // Adds the item's change to a command chain. The chain is either the
  // editor's, which runs it, or editor.can()'s, which only asks whether it
  // would apply here: one function serves both (runInsertItem,
  // canInsertItem).
  command: (chain: ChainedCommands) => ChainedCommands;
};

// The "Image" and "File" entries (ADR-0022, decision 9): choosing one opens
// the browser's file picker; the block itself goes in only after the server
// has the file. They apply only where the page has an uploader (an editable
// editor) and where the caret may hold the block. editor.can() runs the
// command with no dispatch, which must not open a picker.
const pickAttachment = (
  chain: ChainedCommands,
  kind: "file" | "image",
): ChainedCommands => {
  return chain.command(({ editor, state, dispatch }) => {
    const controller = getAttachmentUploadStorage(editor)?.controller ?? null;

    if (
      controller === null ||
      !isAttachmentAllowed(state.doc, state.selection.$from)
    ) {
      return false;
    }

    if (dispatch !== undefined) {
      controller.pick(kind);
    }

    return true;
  });
};

// The blocks the "/" menu and the toolbar's Insert menu offer, in menu
// order (ADR-0009, decision 6). This is the one place a new block is added:
// an entry here shows in both menus. Each command changes the block under
// the caret, as the toolbar's buttons do: a list or quote command toggles,
// so inside a list of the same kind it lifts the line out of it.
const DOCUMENT_INSERT_ITEMS = [
  {
    id: "paragraph",
    label: "Text",
    keywords: ["paragraph", "plain"],
    icon: "text",
    // setParagraph fails on a line that is text already, which would hide
    // "Text" from every plain line; there it counts as done, and choosing
    // it only deletes "/query". Out of a list it lifts the line first.
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.first(({ commands }) => [
        (): boolean => commands.setParagraph(),
        (): boolean =>
          commands.command(({ state }) => {
            return state.selection.$from.parent.type.name === "paragraph";
          }),
      ]),
  },
  {
    id: "heading-1",
    label: "Heading 1",
    keywords: ["h1", "title"],
    icon: "heading1",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.setHeading({ level: 1 }),
  },
  {
    id: "heading-2",
    label: "Heading 2",
    keywords: ["h2", "subtitle"],
    icon: "heading2",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.setHeading({ level: 2 }),
  },
  {
    id: "heading-3",
    label: "Heading 3",
    keywords: ["h3"],
    icon: "heading3",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.setHeading({ level: 3 }),
  },
  {
    id: "bullet-list",
    label: "Bulleted list",
    keywords: ["bullet", "unordered", "ul"],
    icon: "bulletedList",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.toggleBulletList(),
  },
  {
    id: "ordered-list",
    label: "Numbered list",
    keywords: ["ordered", "ol"],
    icon: "numberedList",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.toggleOrderedList(),
  },
  {
    id: "task-list",
    label: "Checklist",
    keywords: ["todo", "task", "checkbox"],
    icon: "checklist",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.toggleTaskList(),
  },
  {
    id: "blockquote",
    label: "Quote",
    keywords: ["blockquote", "citation"],
    icon: "quote",
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.toggleBlockquote(),
  },
  {
    id: "code-block",
    label: "Code block",
    keywords: ["code", "snippet", "pre", "syntax"],
    icon: "codeBlock",
    // The line under the caret becomes a plain-text code block (its
    // language is picked above the code). setCodeBlock, not the toggle,
    // which would turn a code block back into a paragraph: in a code block
    // editor.can() says no, as it does in a callout, a checklist item and
    // a list item's first line, whose content does not allow one.
    command: (chain: ChainedCommands): ChainedCommands => chain.setCodeBlock(),
  },
  {
    id: "table",
    label: "Table",
    keywords: ["grid", "rows", "columns", "spreadsheet"],
    icon: "table",
    // Three by three with a header row, the caret in its first cell. Never
    // in a table (ADR-0009, decision 7: a cell holds paragraphs only) nor
    // in a callout or a checklist item, whose content allows none:
    // insertTable alone would put it a level up, next to the block.
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.command(({ state, commands }) => {
        return (
          isTableAllowed(state.selection.$from) &&
          commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        );
      }),
  },
  {
    id: "image",
    label: "Image",
    keywords: ["picture", "photo", "png", "jpeg", "upload"],
    icon: "image",
    command: (chain: ChainedCommands): ChainedCommands =>
      pickAttachment(chain, "image"),
  },
  {
    id: "file",
    label: "File",
    keywords: ["attachment", "upload", "document", "pdf"],
    icon: "attachment",
    command: (chain: ChainedCommands): ChainedCommands =>
      pickAttachment(chain, "file"),
  },
  {
    id: "horizontal-rule",
    label: "Divider",
    keywords: ["hr", "horizontal", "rule", "line", "separator"],
    icon: "divider",
    // A rule goes in at the caret: on an empty line in place of it, and
    // the caret moves to the line after it (a new one if there is none).
    // Never in a callout or a checklist item (isDividerAllowed): Tiptap
    // would put it a level up and split the block. One command, not a
    // chain of a check and the insert: a chain applies its steps even when
    // a command in it fails.
    command: (chain: ChainedCommands): ChainedCommands =>
      chain.command(({ state, commands }) => {
        return (
          isDividerAllowed(state.selection.$from) &&
          commands.setHorizontalRule()
        );
      }),
  },
  {
    id: "info-callout",
    label: "Info callout",
    keywords: ["callout", "note", "tip", "aside"],
    icon: "callout",
    command: (chain: ChainedCommands): ChainedCommands =>
      setCallout(chain, "info"),
  },
  {
    id: "warning-callout",
    label: "Warning callout",
    keywords: ["caution", "alert", "aside"],
    icon: "warning",
    command: (chain: ChainedCommands): ChainedCommands =>
      setCallout(chain, "warning"),
  },
] as const satisfies readonly InsertItemShape[];

export { DOCUMENT_INSERT_ITEMS };
