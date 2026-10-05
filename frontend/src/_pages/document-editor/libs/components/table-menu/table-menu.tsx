import { type EditorState } from "@tiptap/pm/state";
import { isInTable, selectedRect } from "@tiptap/pm/tables";
import { type ChainedCommands, type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, Fragment, useRef, useState } from "react";
import {
  TABLE_COLUMN_WIDTH,
  TOOLBAR_TOOL_CLASS,
} from "../../constants/constants";
import {
  canResizeColumn,
  hasColumnWidths,
  resetColumnWidths,
  resizeColumn,
} from "../../helpers/helpers";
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

type TableAction = {
  label: string;
  // Whether the action would change the table here.
  isAvailable: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
};

// An action from a Tiptap table command: editor.can() says whether it
// applies (it runs the command without changing the document), and
// `isAvailable` adds a check where can() cannot tell.
const fromCommand = (
  label: string,
  command: (chain: ChainedCommands) => ChainedCommands,
  isAvailable: (state: EditorState) => boolean = () => true,
): TableAction => {
  return {
    label,
    isAvailable: (editor): boolean => {
      return (
        command(editor.can().chain()).run() &&
        isInTable(editor.state) &&
        isAvailable(editor.state)
      );
    },
    run: (editor): void => {
      command(editor.chain().focus()).run();
    },
  };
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

// The table actions, in groups split by a line (ADR-0009, decision 7).
// Merging and splitting cells are not offered (decision 2). The column
// width actions are the keyboard's way to resize a column: prosemirror-
// tables resizes only by a pointer drag (WCAG 2.1.1, 2.5.7).
const TABLE_ACTION_GROUPS: readonly (readonly TableAction[])[] = [
  [
    fromCommand("Insert row above", (chain) => chain.addRowBefore()),
    fromCommand("Insert row below", (chain) => chain.addRowAfter()),
    fromCommand("Insert column left", (chain) => chain.addColumnBefore()),
    fromCommand("Insert column right", (chain) => chain.addColumnAfter()),
  ],
  [
    fromCommand("Delete row", (chain) => chain.deleteRow(), leavesRow),
    fromCommand("Delete column", (chain) => chain.deleteColumn(), leavesColumn),
  ],
  [
    {
      label: "Wider column",
      isAvailable: (editor): boolean =>
        canResizeColumn(editor, TABLE_COLUMN_WIDTH.STEP),
      run: (editor): void => {
        resizeColumn(editor, TABLE_COLUMN_WIDTH.STEP);
      },
    },
    {
      label: "Narrower column",
      isAvailable: (editor): boolean => {
        return canResizeColumn(editor, -TABLE_COLUMN_WIDTH.STEP);
      },
      run: (editor): void => {
        resizeColumn(editor, -TABLE_COLUMN_WIDTH.STEP);
      },
    },
    {
      label: "Reset column widths",
      isAvailable: hasColumnWidths,
      run: (editor): void => {
        resetColumnWidths(editor);
      },
    },
  ],
];

const HEADER_ROW = fromCommand("Header row", (chain) => {
  return chain.toggleHeaderRow();
});

const DELETE_TABLE = fromCommand("Delete table", (chain) => {
  return chain.deleteTable();
});

const TABLE_HINT = "Place the caret in a table to change it";

// The toolbar's "Table" menu, named "Table options" so it does not read as
// "insert a table": the actions for the table under the caret. One
// toolbar control rather than a dozen buttons, so the toolbar, already
// scrolling sideways on a narrow window, grows by one control (ticket
// rich-text/05, «Решения»). Outside a table, and until there is an editor,
// the button stays focusable but aria-disabled, drawn in the faint tone of
// an unavailable control, and the menu stays shut, as with the Insert
// menu; a tooltip says why. An action that does not apply (deleting the
// only row) is a disabled item, which the arrow keys skip. "Header row" is
// a checkbox item (menuitemcheckbox, aria-checked). After a choice the
// caret goes back into the text.
const TableMenu: FC<Properties> = ({ editor, isInTable, hasHeaderRow }) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChosenReference = useRef(false);
  const isDisabled = editor === null || !isInTable;

  const choose = (action: TableAction): void => {
    if (editor === null) {
      return;
    }

    hasChosenReference.current = true;
    action.run(editor);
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
            aria-label="Table options"
            title={editor !== null && !isInTable ? TABLE_HINT : undefined}
            className={cn(
              TOOLBAR_TOOL_CLASS,
              "gap-1 px-2 text-[12.5px] font-normal text-foreground-700",
              "aria-disabled:text-foreground-400",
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
            {TABLE_ACTION_GROUPS.map((group, index) => (
              <Fragment key={group[0]?.label}>
                {index > 0 && <DropdownMenuSeparator />}
                {group.map((action) => (
                  <DropdownMenuItem
                    key={action.label}
                    disabled={!action.isAvailable(editor)}
                    onSelect={() => {
                      choose(action);
                    }}
                  >
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={hasHeaderRow}
              disabled={!HEADER_ROW.isAvailable(editor)}
              onSelect={() => {
                choose(HEADER_ROW);
              }}
            >
              {HEADER_ROW.label}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={!DELETE_TABLE.isAvailable(editor)}
              onSelect={() => {
                choose(DELETE_TABLE);
              }}
            >
              {DELETE_TABLE.label}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { TableMenu };
