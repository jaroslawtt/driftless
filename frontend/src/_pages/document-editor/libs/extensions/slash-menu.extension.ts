import { type EditorState, PluginKey } from "@tiptap/pm/state";
import { type Editor, Extension } from "@tiptap/react";
import {
  exitSuggestion,
  Suggestion,
  type SuggestionProps,
} from "@tiptap/suggestion";
import {
  getInsertItems,
  isInDocumentTitle,
  runInsertItem,
} from "../helpers/helpers";
import { type DocumentInsertItem } from "../types/types";

// What the "/" menu shows. Open, it lists the entries for the typed query
// (possibly none: "No results"), one of them active, and knows where the
// "/" is on screen to hang the list under it.
type SlashMenuState =
  | { isOpen: false }
  | {
      isOpen: true;
      items: readonly DocumentInsertItem[];
      activeIndex: number;
      getAnchorRect: () => DOMRect | null;
    };

// The menu's state outside React: the Suggestion plugin writes it and
// handles the keys, and the SlashMenu component draws it
// (useSyncExternalStore) and passes clicks back.
type SlashMenuStore = {
  subscribe: (listener: () => void) => () => void;
  getState: () => SlashMenuState;
  // Makes an entry the active one (the pointer is over it).
  select: (index: number) => void;
  // Applies an entry: "/query" is deleted, then its command runs.
  choose: (index: number) => void;
  // Closes the menu and leaves "/query" as text, as Escape does.
  dismiss: () => void;
};

type SuggestionUpdate = SuggestionProps<DocumentInsertItem, DocumentInsertItem>;

const CLOSED: SlashMenuState = { isOpen: false };

// The code block arrives with ADR-0009's code ticket; "/" is an ordinary
// character inside it.
const CODE_BLOCK = "codeBlock";

const slashMenuKey = new PluginKey("slashMenu");

const stores = new WeakMap<Editor, SlashMenuStore>();

// "/" opens the menu anywhere except inside a code block and in the
// document's title: its first line, while that line is a heading.
const isSlashMenuAllowed = (state: EditorState, position: number): boolean => {
  const $position = state.doc.resolve(position);

  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.name === CODE_BLOCK) {
      return false;
    }
  }

  return !isInDocumentTitle(state.doc, position);
};

type SlashMenuController = SlashMenuStore & {
  show: (props: SuggestionUpdate) => void;
  hide: () => void;
  handleKeyDown: (event: KeyboardEvent) => boolean;
};

const createSlashMenuStore = (editor: Editor): SlashMenuController => {
  let state: SlashMenuState = CLOSED;
  let command: ((item: DocumentInsertItem) => void) | null = null;
  const listeners = new Set<() => void>();

  const setState = (next: SlashMenuState): void => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const select = (index: number): void => {
    if (state.isOpen && state.activeIndex !== index) {
      setState({ ...state, activeIndex: index });
    }
  };

  // Up and down wrap around the ends of the list.
  const move = (step: number): void => {
    if (state.isOpen && state.items.length > 0) {
      const count = state.items.length;

      select((state.activeIndex + step + count) % count);
    }
  };

  const choose = (index: number): void => {
    const item = state.isOpen ? state.items[index] : undefined;

    if (item !== undefined) {
      command?.(item);
    }
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
    select,
    choose,
    dismiss: (): void => {
      exitSuggestion(editor.view, slashMenuKey);
    },
    // Suggestion reports every change of "/query". While it computes the
    // entries (loading) the list keeps the previous ones rather than flash
    // "No results"; each new query makes the first entry active.
    show: (props): void => {
      if (props.loading) {
        return;
      }

      command = props.command;
      setState({
        isOpen: true,
        items: props.items,
        activeIndex: 0,
        getAnchorRect: () => props.clientRect?.() ?? null,
      });
    },
    hide: (): void => {
      command = null;

      if (state.isOpen) {
        setState(CLOSED);
      }
    },
    // Keys typed into the text while the menu is open. Escape needs nothing
    // here: the SlashMenu popover takes it first and dismisses the menu, and
    // without the popover Suggestion closes the menu on it by itself. Enter
    // with no entries is left to the editor, so it breaks the line as usual.
    handleKeyDown: (event): boolean => {
      if (!state.isOpen || event.isComposing) {
        return false;
      }

      switch (event.key) {
        // With no entries the arrows move the caret, as without the menu.
        case "ArrowDown": {
          move(1);

          return state.items.length > 0;
        }
        case "ArrowUp": {
          move(-1);

          return state.items.length > 0;
        }
        case "Enter": {
          if (state.items.length === 0) {
            return false;
          }

          choose(state.activeIndex);

          return true;
        }
        default: {
          return false;
        }
      }
    },
  };
};

// The menu of a document's editor, or null when the editor has none (a
// viewer's: getDocumentExtensions leaves the extension out).
const getSlashMenuStore = (editor: Editor): SlashMenuStore | null => {
  return stores.get(editor) ?? null;
};

// Typing "/" at the start of a line or after a space opens the list of
// blocks (ADR-0009, decision 6) through Tiptap's Suggestion: what follows
// the "/" filters it, the arrows move the choice, Enter applies it, Escape
// closes the menu and keeps the text. An entry whose command does not apply
// at the caret is left out. The list itself is drawn by the SlashMenu
// component from the store this extension keeps for its editor.
const SlashMenu = Extension.create({
  name: "slashMenu",

  addProseMirrorPlugins() {
    const { editor } = this;
    const store = createSlashMenuStore(editor);

    stores.set(editor, store);

    return [
      Suggestion<DocumentInsertItem, DocumentInsertItem>({
        editor,
        pluginKey: slashMenuKey,
        char: "/",
        allow: ({ state, range }) => {
          return editor.isEditable && isSlashMenuAllowed(state, range.from);
        },
        items: ({ query }) => getInsertItems(editor, query),
        command: ({ range, props: item }) => {
          runInsertItem(editor, item, range);
        },
        render: () => ({
          onStart: store.show,
          onUpdate: store.show,
          onExit: store.hide,
          onKeyDown: ({ event }): boolean => store.handleKeyDown(event),
        }),
      }),
    ];
  },
});

export { getSlashMenuStore, SlashMenu, type SlashMenuState };
