import {
  type CollaborationUser,
  collaborationUserValidationSchema,
  PRESENCE_COLORS,
} from "@shared/index";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Plugin, PluginKey, type PluginView } from "@tiptap/pm/state";
import { type DecorationAttrs } from "@tiptap/pm/view";
import { type Awareness } from "y-protocols/awareness";
import { z } from "zod";

// y-tiptap draws a caret only for a user whose `color` is #rrggbb (it warns
// about anything else on every redraw), and CollaborationCaret turns any
// other colour into "transparent" before `render` sees it. Presence carries
// a palette key instead (ADR-0010, decision 14), so the carets get a copy of
// each state with this colour in `color`, which nothing draws, and the key
// in `presenceColor`, which the class and the theme tokens draw.
const CARET_LIBRARY_COLOR = "#000000";

const caretUserSchema = z.object({
  name: z.string(),
  presenceColor: z.enum(PRESENCE_COLORS),
});

type PresenceState = Record<string, unknown>;

type CaretAwareness = {
  readonly states: Map<number, PresenceState>;
  getStates: () => Map<number, PresenceState>;
  getLocalState: () => null | PresenceState;
  setLocalStateField: (field: string, value: unknown) => void;
  on: (...parameters: Parameters<Awareness["on"]>) => void;
  off: (...parameters: Parameters<Awareness["off"]>) => void;
};

// The awareness surface CollaborationCaret and y-tiptap's cursor plugin
// use, over the page's own: every state whose `user` the room vouched for,
// in the carets' shape; the rest (no `user`, or a shape the room never
// writes) draws no caret.
const getCaretAwareness = (awareness: Awareness): CaretAwareness => {
  const getStates = (): Map<number, PresenceState> => {
    const states = new Map<number, PresenceState>();

    for (const [clientId, state] of awareness.getStates()) {
      const user = collaborationUserValidationSchema.safeParse(state["user"]);

      if (user.success) {
        states.set(clientId, {
          ...state,
          user: {
            ...user.data,
            color: CARET_LIBRARY_COLOR,
            presenceColor: user.data.color,
          },
        });
      }
    }

    return states;
  };

  return {
    get states(): Map<number, PresenceState> {
      return getStates();
    },
    getStates,
    getLocalState: () => awareness.getLocalState(),
    setLocalStateField: (field, value): void => {
      awareness.setLocalStateField(field, value);
    },
    on: (...parameters): void => {
      awareness.on(...parameters);
    },
    off: (...parameters): void => {
      awareness.off(...parameters);
    },
  };
};

// Another person's caret: a 2px bar in their colour that takes no width
// (the borders sit in negative margins, so text never moves), with their
// name above it. It is a widget decoration inside the text, never focused,
// and hidden from screen readers: inside the text box anything it said would
// be read into the text and split its words; who is here is the top bar's
// avatar list.
const renderCollaborationCaret = (
  user: Record<string, unknown>,
): HTMLElement => {
  const caret = document.createElement("span");
  const parsed = caretUserSchema.safeParse(user);

  caret.className = "collaboration-caret";
  caret.setAttribute("aria-hidden", "true");

  if (!parsed.success) {
    return caret;
  }

  const label = document.createElement("span");

  caret.dataset["color"] = parsed.data.presenceColor;
  label.className = "collaboration-caret__label";
  label.textContent = parsed.data.name;
  caret.append(label);

  return caret;
};

// Another person's selection, tinted in their colour.
const getCollaborationSelectionAttributes = (
  user: Record<string, unknown>,
): DecorationAttrs => {
  const parsed = caretUserSchema.safeParse(user);

  return parsed.success
    ? {
        nodeName: "span",
        class: "collaboration-selection",
        "data-color": parsed.data.presenceColor,
      }
    : {};
};

// The carets and selections of everyone else in the document's room
// (ADR-0010, decision 14), drawn from the page's presence with the theme's
// presence tokens. The editor's own caret and selection, and the user's
// name and colour, go into that presence (`user`, `cursor`); the room
// writes the name and colour again, so what goes out here is only a hint.
type Box = Pick<DOMRect, "bottom" | "left" | "right" | "top">;

type CaretLabelPlacement = {
  // Above the line; below it (the first line of a container); over the line
  // itself (no room either way: a one-line code block, a one-row table).
  placement: "above" | "below" | "line";
  // From the caret rightwards, or leftwards near the container's right edge.
  align: "end" | "start";
};

// Where a caret's name label goes inside the box that would clip it: a
// table's wrapper or a code block (both scroll sideways) or the page's
// scroll area. Leftwards and upwards overflow is only clipped, but
// downwards and rightwards overflow would also grow the scroll area (a
// scrollbar, a taller table), so the label never goes there.
const getCaretLabelPlacement = ({
  caret,
  label,
  container,
}: {
  caret: Box;
  label: { height: number; width: number };
  container: Box;
}): CaretLabelPlacement => {
  const placement =
    caret.top - label.height >= container.top
      ? "above"
      : caret.bottom + label.height <= container.bottom
        ? "below"
        : "line";

  return {
    placement,
    align: caret.left + label.width <= container.right ? "start" : "end",
  };
};

const getScrollParent = (element: HTMLElement): HTMLElement | null => {
  for (
    let parent = element.parentElement;
    parent !== null;
    parent = parent.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(parent);

    if (overflowX !== "visible" || overflowY !== "visible") {
      return parent;
    }
  }

  return null;
};

// Every caret label placed after each redraw (getCaretLabelPlacement); the
// carets inside a table or a code block against that, the rest against the
// page's scroll area, looked up on each pass (the editor's view is created
// before React moves it into the page). Attribute changes inside a widget
// are not ProseMirror's to observe.
const placeCaretLabels = (root: HTMLElement): void => {
  let scrollParent: HTMLElement | null | undefined;

  for (const caret of root.querySelectorAll<HTMLElement>(
    ".collaboration-caret",
  )) {
    const label = caret.querySelector<HTMLElement>(
      ".collaboration-caret__label",
    );
    const container =
      caret.closest<HTMLElement>(".tableWrapper, pre") ??
      (scrollParent ??= getScrollParent(root));

    if (label === null || container === null) {
      continue;
    }

    const { placement, align } = getCaretLabelPlacement({
      caret: caret.getBoundingClientRect(),
      label: { height: label.offsetHeight, width: label.offsetWidth },
      container: container.getBoundingClientRect(),
    });

    caret.dataset["placement"] = placement;
    caret.dataset["align"] = align;
  }
};

const DocumentCollaborationCaret = CollaborationCaret.extend({
  addOptions() {
    return {
      ...this.parent?.(),
      render: renderCollaborationCaret,
      selectionRender: getCollaborationSelectionAttributes,
    };
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey("collaborationCaretLabels"),
        view: (view): PluginView => ({
          update: (): void => {
            placeCaretLabels(view.dom);
          },
        }),
      }),
    ];
  },
});

const getDocumentCollaborationCaret = ({
  awareness,
  user,
}: {
  awareness: Awareness;
  user: CollaborationUser;
}): ReturnType<typeof DocumentCollaborationCaret.configure> => {
  return DocumentCollaborationCaret.configure({
    provider: { awareness: getCaretAwareness(awareness) },
    user,
  });
};

export {
  getCaretLabelPlacement,
  getCollaborationSelectionAttributes,
  getDocumentCollaborationCaret,
  renderCollaborationCaret,
};
