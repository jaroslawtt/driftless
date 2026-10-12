import {
  type CollaborationUser,
  collaborationUserValidationSchema,
  PRESENCE_COLORS,
} from "@shared/index";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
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
// name above it. It is a widget decoration inside the text, never focused;
// as an image named after the person, it reads as "Ada Lovelace's cursor"
// rather than as a word of the text.
const renderCollaborationCaret = (
  user: Record<string, unknown>,
): HTMLElement => {
  const caret = document.createElement("span");
  const parsed = caretUserSchema.safeParse(user);

  caret.className = "collaboration-caret";

  if (!parsed.success) {
    caret.setAttribute("aria-hidden", "true");

    return caret;
  }

  const label = document.createElement("span");

  caret.dataset["color"] = parsed.data.presenceColor;
  caret.setAttribute("role", "img");
  caret.setAttribute("aria-label", `${parsed.data.name}'s cursor`);
  label.className = "collaboration-caret__label";
  label.setAttribute("aria-hidden", "true");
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
const DocumentCollaborationCaret = CollaborationCaret.extend({
  addOptions() {
    return {
      ...this.parent?.(),
      render: renderCollaborationCaret,
      selectionRender: getCollaborationSelectionAttributes,
    };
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
  getCollaborationSelectionAttributes,
  getDocumentCollaborationCaret,
  renderCollaborationCaret,
};
