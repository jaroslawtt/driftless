import { type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, useRef, useState } from "react";
import { BLOCK_TYPES, TOOLBAR_TOOL_CLASS } from "../../constants/constants";
import { type BlockType } from "../../types/types";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  editor: Editor | null;
  blockType: BlockType;
};

const isBlockType = (value: string): value is BlockType => {
  return BLOCK_TYPES.some((type) => type.value === value);
};

const applyBlockType = (editor: Editor, value: BlockType): void => {
  const type = BLOCK_TYPES.find((candidate) => candidate.value === value);

  if (type === undefined) {
    return;
  }

  switch (type.node) {
    case "paragraph": {
      editor.chain().focus().setParagraph().run();
      break;
    }

    case "heading": {
      editor.chain().focus().setHeading({ level: type.level }).run();
      break;
    }

    case "codeBlock": {
      editor.chain().focus().setCodeBlock().run();
      break;
    }

    default: {
      const exhaustive: never = type;

      return exhaustive;
    }
  }
};

// The "Paragraph" menu: its label is the type of the block under the caret,
// and choosing another type converts that block. The visible label is only
// the type, so the accessible name adds what the button is for and still
// contains the visible words (WCAG 2.5.3, label in name).
// After a choice the caret goes back into the document; Escape returns focus
// to the button, as a menu should. Until the editor exists the menu stays
// shut but the button stays focusable, marked aria-disabled.
const BlockTypeMenu: FC<Properties> = ({ editor, blockType }) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChosenReference = useRef(false);
  const current =
    BLOCK_TYPES.find(({ value }) => value === blockType) ?? BLOCK_TYPES[0];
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
            aria-label={`Block type: ${current.label}`}
            className={cn(
              TOOLBAR_TOOL_CLASS,
              "px-2.5 text-[12.5px] font-normal text-foreground-700",
            )}
          >
            <span className="grid">
              {/* Reserve the widest choice in the current font, including
                  before the editor mounts. Invisible choices stay out of
                  the accessible name and never move neighbouring tools. */}
              {BLOCK_TYPES.map(({ value, label }) => (
                <span
                  key={value}
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1"
                >
                  {label}
                </span>
              ))}
              <span className="col-start-1 row-start-1 text-left">
                {current.label}
              </span>
            </span>
          </Button>
        </DropdownMenuTrigger>
      </Toolbar.Button>
      <DropdownMenuContent
        align="start"
        className="w-40"
        onCloseAutoFocus={(event) => {
          // Runs when the menu has finished closing — in a browser after
          // its close animation, which is later than the frame in which the
          // command's own focus() lands. Without this Radix would then move
          // focus back to the button. So the caret is put back here, at once.
          if (hasChosenReference.current && editor !== null) {
            event.preventDefault();
            editor.view.focus();
          }

          hasChosenReference.current = false;
        }}
      >
        <DropdownMenuRadioGroup
          value={blockType}
          onValueChange={(value) => {
            if (editor !== null && isBlockType(value)) {
              hasChosenReference.current = true;
              applyBlockType(editor, value);
            }
          }}
        >
          {BLOCK_TYPES.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { BlockTypeMenu };
