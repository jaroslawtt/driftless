import { type EditorState } from "@tiptap/pm/state";
import { isInTable, selectedRect } from "@tiptap/pm/tables";
import { type ChainedCommands, type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, Fragment, useRef, useState } from "react";
import { TOOLBAR_TOOL_CLASS } from "../../constants/constants";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  editor: Editor | null;
  // The caret (or a cell selection) is in a table.
  isInTable: boolean;
  // The first row of that table is the header row.
  hasHeaderRow: boolean;
};

type TableCommand = {
  label: string;
  command: (chain: ChainedCommands) => ChainedCommands;
  // Whether the command would change the table here, when editor.can()
  // cannot tell.
  isAvailable?: (state: EditorState) => boolean;
};

// Whether the selected cells leave a row, or a column, standing.
// prosemirror-tables refuses to delete every row or every column, but its
// deleteRow and deleteColumn answer editor.can() with true anyway (the
// check runs only when dispatching), and the item would do nothing.
const leavesRow = (state: EditorState): boolean => {
  const { top, bottom, map } = selectedRect(state);

  return top > 0 || bottom < map.height;
};

const leavesColumn = (state: EditorState): boolean => {
  const { left, right, map } = selectedRect(state);

  return left > 0 || right < map.width;
};

// The table commands, in groups split by a line (ADR-0009, decision 7).
// Merging and splitting cells are not offered (decision 2).
const ROW_AND_COLUMN_COMMANDS: readonly (readonly TableCommand[])[] = [
  [
    {
      label: "Insert row above",
      command: (chain) => chain.addRowBefore(),
    },
    {
      label: "Insert row below",
      command: (chain) => chain.addRowAfter(),
    },
    {
      label: "Insert column left",
      command: (chain) => chain.addColumnBefore(),
    },
    {
      label: "Insert column right",
      command: (chain) => chain.addColumnAfter(),
    },
  ],
  [
    {
      label: "Delete row",
      command: (chain) => chain.deleteRow(),
      isAvailable: leavesRow,
    },
    {
      label: "Delete column",
      command: (chain) => chain.deleteColumn(),
      isAvailable: leavesColumn,
    },
  ],
];

const TABLE_HINT = "Place the caret in a table to change it";

// Whether the command applies here: editor.can() runs it without changing
// the document, and isInTable guards selectedRect, which throws
// outside a table.
const canRun = (
  editor: Editor,
  { command, isAvailable }: Pick<TableCommand, "command" | "isAvailable">,
): boolean => {
  if (!command(editor.can().chain()).run()) {
    return false;
  }

  return (
    isAvailable === undefined ||
    (isInTable(editor.state) && isAvailable(editor.state))
  );
};

// The toolbar's "Table" menu: the commands for the table under the caret.
// One toolbar control rather than eight buttons, so the toolbar, already
// scrolling sideways on a narrow window, grows by one control (ticket
// rich-text/05, «Решения»). Outside a table, and until there is an editor,
// the button stays focusable but aria-disabled and the menu stays shut, as
// with the Insert menu; a tooltip says why. A command that does not apply
// (deleting the only row) is a disabled item, which the arrow keys skip.
// "Header row" is a checkbox item (menuitemcheckbox, aria-checked). After
// a choice the caret goes back into the text.
const TableMenu: FC<Properties> = ({ editor, isInTable, hasHeaderRow }) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChosenReference = useRef(false);
  const isDisabled = editor === null || !isInTable;

  const run = (command: TableCommand["command"]): void => {
    if (editor === null) {
      return;
    }

    hasChosenReference.current = true;
    command(editor.chain().focus()).run();
  };

  return (
    <DropdownMenu
      open={isOpen && !isDisabled}
      onOpenChange={(open) => {
        setIsOpen(open && !isDisabled);
      }}
    >
      <Toolbar.Button asChild>
        <DropdownMenuTrigger
          asChild
          aria-disabled={isDisabled ? "true" : undefined}
        >
          <Button
            type="button"
            variant="ghost"
            title={editor !== null && !isInTable ? TABLE_HINT : undefined}
            className={cn(
              TOOLBAR_TOOL_CLASS,
              "gap-1 px-2 text-[12.5px] font-normal text-foreground-700",
            )}
          >
            <Icon name="table" className="size-[14px]" />
            Table
          </Button>
        </DropdownMenuTrigger>
      </Toolbar.Button>
      <DropdownMenuContent
        align="start"
        className="w-48"
        onCloseAutoFocus={(event) => {
          // As in InsertMenu: the menu finishes closing after the
          // command's own focus(), and Radix would then focus the button.
          if (hasChosenReference.current && editor !== null) {
            event.preventDefault();
            editor.view.focus();
          }

          hasChosenReference.current = false;
        }}
      >
        {editor !== null && (
          <>
            {ROW_AND_COLUMN_COMMANDS.map((group, index) => (
              <Fragment key={group[0]?.label}>
                {index > 0 && <DropdownMenuSeparator />}
                {group.map((item) => (
                  <DropdownMenuItem
                    key={item.label}
                    disabled={!canRun(editor, item)}
                    onSelect={() => {
                      run(item.command);
                    }}
                  >
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={hasHeaderRow}
              disabled={
                !canRun(editor, {
                  command: (chain) => chain.toggleHeaderRow(),
                })
              }
              onSelect={() => {
                run((chain) => chain.toggleHeaderRow());
              }}
            >
              Header row
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={
                !canRun(editor, { command: (chain) => chain.deleteTable() })
              }
              onSelect={() => {
                run((chain) => chain.deleteTable());
              }}
            >
              Delete table
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { TableMenu };
