import { getLinkHref } from "@shared/index";
import { type Editor } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, type FormEvent, useId, useRef, useState } from "react";
import { Icon } from "~/libs/components/components";
import {
  Button,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/libs/components/ui/ui";

type Properties = {
  editor: Editor | null;
  // The href of the link under the caret, or null when there is none.
  href: string | null;
  isActive: boolean;
  // No link applies at the selection (it is all in a code block): the
  // button is shown but marked aria-disabled, as without an editor.
  isUnavailable?: boolean;
  className: string;
};

const INVALID_LINK_MESSAGE =
  "Use a link that starts with http://, https:// or mailto:";

const applyLink = (editor: Editor, href: string): void => {
  const chain = editor.chain().focus().extendMarkRange("link");

  // With nothing selected and no link under the caret there is no text to
  // link, so the address itself goes in as the link's text.
  if (editor.state.selection.empty && !editor.isActive("link")) {
    chain
      .insertContent({
        type: "text",
        text: href,
        marks: [{ type: "link", attrs: { href } }],
      })
      .run();

    return;
  }

  chain.setLink({ href }).run();
};

// The toolbar's Link control: a popover with one URL field that adds a link
// to the selection, changes the link under the caret, or removes it. Only
// http, https and mailto are accepted; anything else stays in the field with
// an error, and nothing is applied. After Apply or Remove the caret goes
// back into the document; Escape returns focus to the button.
const LinkPopover: FC<Properties> = ({
  editor,
  href,
  isActive,
  isUnavailable = false,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const hasAppliedReference = useRef(false);
  const inputId = useId();
  const errorId = useId();
  const isDisabled = editor === null || isUnavailable;

  const handleOpenChange = (open: boolean): void => {
    if (open && isDisabled) {
      return;
    }

    if (open) {
      setValue(href ?? "");
      setError(null);
    }

    setIsOpen(open);
  };

  const close = (): void => {
    hasAppliedReference.current = true;
    setIsOpen(false);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (editor === null) {
      return;
    }

    const nextHref = getLinkHref(value);

    if (nextHref === null) {
      setError(INVALID_LINK_MESSAGE);

      return;
    }

    applyLink(editor, nextHref);
    close();
  };

  const handleRemove = (): void => {
    if (editor === null) {
      return;
    }

    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    close();
  };

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <Toolbar.Button asChild>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            aria-label="Link"
            aria-pressed={isActive}
            aria-disabled={isDisabled ? "true" : undefined}
            className={className}
          >
            <Icon name="link" className="size-[15px]" />
          </Button>
        </PopoverTrigger>
      </Toolbar.Button>
      <PopoverContent
        align="start"
        aria-label="Link"
        className="w-80"
        onCloseAutoFocus={(event) => {
          // After Apply or Remove the caret goes back into the text, here
          // rather than only in the command's delayed focus(): this runs
          // after the close animation and would otherwise hand focus to the
          // Link button. After Escape Radix returns focus to the button.
          if (hasAppliedReference.current && editor !== null) {
            event.preventDefault();
            editor.view.focus();
          }

          hasAppliedReference.current = false;
        }}
      >
        <form
          noValidate
          className="flex flex-col gap-2"
          onSubmit={handleSubmit}
        >
          <Label htmlFor={inputId}>URL</Label>
          <Input
            id={inputId}
            type="text"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            placeholder="https://"
            value={value}
            aria-invalid={error === null ? undefined : true}
            aria-describedby={error === null ? undefined : errorId}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
          />
          {error !== null && (
            <p id={errorId} role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {isActive && (
              <Button type="button" variant="ghost" onClick={handleRemove}>
                Remove link
              </Button>
            )}
            <Button type="submit">Apply</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};

export { LinkPopover };
