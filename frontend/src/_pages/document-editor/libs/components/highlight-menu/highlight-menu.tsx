import { HIGHLIGHT_COLORS, type HighlightColor } from "@shared/index";
import { type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, useRef, useState } from "react";
import { HIGHLIGHT_OPTIONS } from "../../constants/constants";
import { isHighlightColor } from "../../helpers/helpers";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  editor: Editor | null;
  // The highlight colour under the caret, or null for none.
  color: HighlightColor | null;
  className: string;
};

// The toolbar's "Highlight" button and its palette (ADR-0009, decision 4):
// the five colours by name, the current one checked, and "Remove highlight".
// The button is pressed while the text under the caret is highlighted. As in
// BlockTypeMenu, the caret goes back into the text after a choice, Escape
// returns focus to the button, and without an editor the menu stays shut
// while the button stays focusable, marked aria-disabled.
const HighlightMenu: FC<Properties> = ({ editor, color, className }) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChosenReference = useRef(false);
  const isDisabled = editor === null;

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
            aria-label="Highlight"
            aria-pressed={color !== null}
            className={className}
          >
            <Icon name="highlight" className="size-[15px]" />
          </Button>
        </DropdownMenuTrigger>
      </Toolbar.Button>
      <DropdownMenuContent
        align="start"
        className="w-44"
        onCloseAutoFocus={(event) => {
          // See BlockTypeMenu: without this Radix would move focus back to
          // the button after the command has put the caret in the text.
          if (hasChosenReference.current && editor !== null) {
            event.preventDefault();
            editor.view.focus();
          }

          hasChosenReference.current = false;
        }}
      >
        <DropdownMenuRadioGroup
          value={color ?? ""}
          onValueChange={(value) => {
            if (editor !== null && isHighlightColor(value)) {
              hasChosenReference.current = true;
              editor.chain().focus().setHighlight({ color: value }).run();
            }
          }}
        >
          {HIGHLIGHT_COLORS.map((key) => {
            const { label, swatchClass } = HIGHLIGHT_OPTIONS[key];

            return (
              <DropdownMenuRadioItem key={key} value={key}>
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 rounded-sm border border-border",
                    swatchClass,
                  )}
                />
                {label}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={color === null}
          onSelect={() => {
            if (editor !== null) {
              hasChosenReference.current = true;
              editor.chain().focus().unsetHighlight().run();
            }
          }}
        >
          Remove highlight
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { HighlightMenu };
