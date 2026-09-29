import { type Editor } from "@tiptap/react";
import {
  type FC,
  type RefObject,
  useEffect,
  useId,
  useMemo,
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
  // One anchor per editor that reads where the "/" is now; the popover
  // measures it every frame while open (updatePositionStrategy), so the
  // list follows the "/" when a line wraps or the text scrolls. A new
  // editor gets a new anchor, bound to its store and its text.
  const anchorReference = useMemo((): RefObject<Anchor> => {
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
  }, [editor, store]);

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

  // The active entry stays in view in a list taller than its box: when the
  // arrows move it, and when a new query changes the list under it.
  // The listbox is kept in state, not read by id: the popover's portal adds
  // it a render after the menu opens, and the scroll must wait for it.
  const items = state.isOpen ? state.items : null;
  const [listbox, setListbox] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (listbox !== null && activeOptionId !== null) {
      // jsdom has no scrollIntoView.
      listbox
        .querySelector("[aria-selected=true]")
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [listbox, activeOptionId, items]);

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
            // Hidden while the "/" is scrolled out of the text's column,
            // rather than drawn over the toolbar.
            hideWhenDetached
            className="max-h-[min(20rem,var(--radix-popover-content-available-height))] w-56 gap-0 overflow-y-auto p-1"
            // A press anywhere in the list — an entry, the padding, the gap
            // between entries, "No results" — keeps focus and the selection
            // in the text; the content is focusable (tabIndex -1) and would
            // otherwise take focus, and keys would stop reaching the editor.
            // A click still chooses the entry under it.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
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
            <div
              ref={setListbox}
              role="listbox"
              id={listboxId}
              aria-label="Insert block"
            >
              {state.items.map((item, index) => {
                const isActive = index === state.activeIndex;

                return (
                  <div
                    key={item.id}
                    id={getOptionId(item.id)}
                    role="option"
                    aria-selected={isActive}
                    // The look of the Insert menu's DropdownMenuItem, with
                    // aria-selected where that one has focus.
                    className={cn(
                      "flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none",
                      isActive &&
                        "bg-accent text-accent-foreground *:text-accent-foreground",
                    )}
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
              <p className="px-1.5 py-1 text-sm text-foreground-600">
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
