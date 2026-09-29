import { type Editor } from "@tiptap/react";
import {
  type FC,
  type RefObject,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import {
  getSlashMenuStore,
  type SlashMenuState,
} from "../../extensions/extensions";
import { Icon } from "~/libs/components/components";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  editor: Editor;
};

type Anchor = {
  getBoundingClientRect: () => DOMRect;
  // The element whose scrolling containers move the anchor: Floating UI
  // repositions the list when they scroll.
  contextElement: Element;
};

const CLOSED: SlashMenuState = { isOpen: false };

const subscribeToNothing = (): (() => void) => {
  return () => {};
};

const getClosed = (): SlashMenuState => CLOSED;

const getResultsLabel = (count: number): string => {
  if (count === 0) {
    return "No results";
  }

  return count === 1 ? "1 result" : `${String(count)} results`;
};

// The field's attributes while the menu is open (ADR-0009, decision 6): the
// APG combobox pattern with the field keeping role="textbox" — a combobox
// role would rename the document for a screen reader on every "/", and
// aria-expanded is not allowed on a textbox. ProseMirror leaves them alone:
// it removes only the attributes it set itself.
const setFieldAttribute = (
  field: Element,
  name: string,
  value: string | null,
): void => {
  if (value === null) {
    field.removeAttribute(name);
  } else {
    field.setAttribute(name, value);
  }
};

// The "/" menu's list (the SlashMenu extension keeps its state): a Radix
// popover hung under the typed "/" by a virtual anchor, so it flips above
// the line near the bottom of the window. Focus stays in the text — the
// popover neither takes it on open nor moves it on close — and the keys
// reach the list through the extension; a click chooses an entry without
// taking focus either. The number of entries is announced by a polite live
// region, which exists before the menu opens so the first count is read.
const SlashMenu: FC<Properties> = ({ editor }) => {
  const store = getSlashMenuStore(editor);
  const state = useSyncExternalStore(
    store?.subscribe ?? subscribeToNothing,
    store?.getState ?? getClosed,
    getClosed,
  );
  const listboxId = useId();
  const getOptionId = (id: string): string => `${listboxId}-${id}`;
  const activeItem = state.isOpen ? state.items[state.activeIndex] : undefined;
  const activeOptionId =
    activeItem === undefined ? null : getOptionId(activeItem.id);
  // One anchor for the menu's life that reads where the "/" is now; the
  // popover measures it every frame while open (updatePositionStrategy), so
  // the list follows the "/" when a line wraps or the text scrolls.
  const [anchorReference] = useState((): RefObject<Anchor> => {
    return {
      current: {
        getBoundingClientRect: (): DOMRect => {
          const current = store?.getState() ?? CLOSED;

          return (
            (current.isOpen ? current.getAnchorRect() : null) ?? new DOMRect()
          );
        },
        contextElement: editor.view.dom,
      },
    };
  });

  useEffect(() => {
    const field = editor.view.dom;

    setFieldAttribute(field, "aria-controls", state.isOpen ? listboxId : null);
    setFieldAttribute(field, "aria-autocomplete", state.isOpen ? "list" : null);
    setFieldAttribute(field, "aria-activedescendant", activeOptionId);
  }, [editor, state.isOpen, listboxId, activeOptionId]);

  // The attributes go with the menu: also when the editor goes away first.
  useEffect(() => {
    return (): void => {
      if (!editor.isDestroyed) {
        const field = editor.view.dom;

        for (const name of [
          "aria-controls",
          "aria-autocomplete",
          "aria-activedescendant",
        ]) {
          field.removeAttribute(name);
        }
      }
    };
  }, [editor]);

  useEffect(() => {
    if (activeOptionId !== null) {
      // jsdom has no scrollIntoView.
      document
        .getElementById(activeOptionId)
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [activeOptionId]);

  return (
    <>
      <Popover
        open={state.isOpen}
        onOpenChange={(open) => {
          // Escape, a click outside the list and the text, or focus moving
          // elsewhere: Radix closes the popover, and the menu closes with
          // it, keeping "/query" as text.
          if (!open) {
            store?.dismiss();
          }
        }}
      >
        <PopoverAnchor virtualRef={anchorReference} />
        {state.isOpen && (
          <PopoverContent
            role="presentation"
            align="start"
            side="bottom"
            sideOffset={6}
            collisionPadding={8}
            updatePositionStrategy="always"
            className="max-h-[min(20rem,var(--radix-popover-content-available-height))] w-56 gap-0 overflow-y-auto p-1"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
            }}
            onInteractOutside={(event) => {
              // The text is where focus belongs while the menu is open: focus
              // coming back to it (the new document's autofocus, a return to
              // the window) must not close the menu, and a click in it moves
              // the caret, which closes the menu by itself once the caret
              // leaves "/query".
              if (
                event.target instanceof Node &&
                editor.view.dom.contains(event.target)
              ) {
                event.preventDefault();
              }
            }}
          >
            <div role="listbox" id={listboxId} aria-label="Insert block">
              {state.items.map((item, index) => {
                const isActive = index === state.activeIndex;

                return (
                  <div
                    key={item.id}
                    id={getOptionId(item.id)}
                    role="option"
                    aria-selected={isActive}
                    className={cn(
                      "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-foreground-700",
                      isActive && "bg-accent text-accent-foreground",
                    )}
                    onMouseDown={(event) => {
                      // Keeps focus and the selection in the text.
                      event.preventDefault();
                    }}
                    onMouseMove={() => {
                      store?.select(index);
                    }}
                    onClick={() => {
                      store?.choose(index);
                    }}
                  >
                    <Icon
                      name={item.icon}
                      className="size-4 shrink-0 text-foreground-600"
                    />
                    {item.label}
                  </div>
                );
              })}
            </div>
            {state.items.length === 0 && (
              <p className="px-2 py-1.5 text-[13px] text-foreground-600">
                No results
              </p>
            )}
          </PopoverContent>
        )}
      </Popover>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {state.isOpen ? getResultsLabel(state.items.length) : ""}
      </div>
    </>
  );
};

export { SlashMenu };
