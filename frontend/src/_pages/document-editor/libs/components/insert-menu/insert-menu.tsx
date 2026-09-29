import { type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, useRef, useState } from "react";
import {
  DOCUMENT_INSERT_ITEMS,
  TOOLBAR_TOOL_CLASS,
} from "../../constants/constants";
import { canInsertItem, runInsertItem } from "../../helpers/helpers";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  editor: Editor | null;
  // The caret is in the document's title: no block goes there, as "/" does
  // not open there either (ADR-0009, decision 6).
  isInTitle: boolean;
};

const TITLE_HINT = "Blocks can't be inserted into the title";

// The toolbar's "Insert" menu: the same entries as the "/" menu
// (DOCUMENT_INSERT_ITEMS), applied at the caret. An entry that does not
// apply there is shown but disabled, so the menu keeps its shape. After a
// choice the caret goes back into the text; Escape returns focus to the
// button. Until the editor exists, and while a new document is blank (the
// toolbar gets no editor then), the menu stays shut but the button stays
// focusable, marked aria-disabled — as BlockTypeMenu does. The same holds
// while the caret is in the title, and a tooltip (the button's description)
// says why.
const InsertMenu: FC<Properties> = ({ editor, isInTitle }) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChosenReference = useRef(false);
  const isDisabled = editor === null || isInTitle;

  return (
    <DropdownMenu
      open={isOpen}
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
            title={editor !== null && isInTitle ? TITLE_HINT : undefined}
            className={cn(
              TOOLBAR_TOOL_CLASS,
              "gap-1 px-2 text-[12.5px] font-normal text-foreground-700",
            )}
          >
            <Icon name="plus" className="size-[14px]" />
            Insert
          </Button>
        </DropdownMenuTrigger>
      </Toolbar.Button>
      <DropdownMenuContent
        align="start"
        className="w-48"
        onCloseAutoFocus={(event) => {
          // As in BlockTypeMenu: the menu finishes closing after the
          // command's own focus(), and Radix would then focus the button.
          if (hasChosenReference.current && editor !== null) {
            event.preventDefault();
            editor.view.focus();
          }

          hasChosenReference.current = false;
        }}
      >
        {editor !== null &&
          DOCUMENT_INSERT_ITEMS.map((item) => (
            <DropdownMenuItem
              key={item.id}
              disabled={!canInsertItem(editor, item)}
              onSelect={() => {
                hasChosenReference.current = true;
                runInsertItem(editor, item);
              }}
            >
              <Icon
                name={item.icon}
                className="size-4 shrink-0 text-foreground-600"
              />
              {item.label}
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { InsertMenu };
