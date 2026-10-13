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

// How long the pointer rests on a caret's tab before the name opens over
// the line (the "line" placement): long enough that a pointer crossing the
// 6px tab on its way into the text opens nothing.
const CARET_LABEL_OPEN_DELAY = 300;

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
//
// Where neither above nor below the line has room (`data-placement="line"`:
// a one-line code block, a one-row table) the label would cover the text to
// the caret's right for as long as the person stays there. There the caret
// shows a small tab in their colour instead, and the name opens over the
// line once the pointer has rested on the tab for CARET_LABEL_OPEN_DELAY
// (`data-label-open`), so a pointer passing over the tab on its way into
// the text opens nothing. Nothing of the caret takes the pointer: a click
// or a drag-select on the tab or the opened name lands in the text beneath,
// and the hover is worked out from their boxes (createCaretLabelHover). The
// opened name stays while the pointer is on it (WCAG 1.4.13, hoverable);
// Escape or a press closes it (`data-label-dismissed`, dismissible), and
// leaving it clears both. The label keeps its layout while hidden, so it is
// measured at its full size in every placement.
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

  const tab = document.createElement("span");
  const label = document.createElement("span");

  caret.dataset["color"] = parsed.data.presenceColor;
  tab.className = "collaboration-caret__tab";
  label.className = "collaboration-caret__label";
  label.textContent = parsed.data.name;
  caret.append(tab, label);

  return caret;
};

// Escape or a press closes every name a hover opened over the text, until
// the pointer leaves that caret.
const dismissOpenCaretLabels = (root: HTMLElement): void => {
  for (const caret of root.querySelectorAll<HTMLElement>(
    ".collaboration-caret[data-label-open]:not([data-label-dismissed])",
  )) {
    caret.dataset["labelDismissed"] = "";
  }
};

type Point = { x: number; y: number };

const isPointInBox = ({ x, y }: Point, box: Box): boolean => {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
};

const closeCaretLabel = (caret: HTMLElement): void => {
  delete caret.dataset["labelOpen"];
  delete caret.dataset["labelDismissed"];
};

const LINE_CARET_SELECTOR = ".collaboration-caret[data-placement=line]";

// The hover of the "line" carets' tabs and opened names, from the pointer's
// position over the editor: the caret's parts take no pointer events, so
// that a press there reaches the text. A caret is hovered while the
// pointer is on its tab, or on its name once the name is open and not
// dismissed; the caret already hovered is tried first, so its opened name
// lying over another caret's tab keeps it. Resting on the tab for
// CARET_LABEL_OPEN_DELAY opens the name, if that caret is still hovered,
// still in the editor and still in the "line" place; leaving the caret closes it and
// forgets a dismissal; `dismiss` (a press, Escape) cancels a pending open
// and closes the names until the pointer leaves. Each move reads every box
// first and writes after, and only a change.
const createCaretLabelHover = (
  root: HTMLElement,
): {
  move: (point: Point) => void;
  leave: () => void;
  dismiss: () => void;
  destroy: () => void;
} => {
  let hovered: HTMLElement | null = null;
  let openTimer: ReturnType<typeof setTimeout> | undefined;

  const isOverCaret = (caret: HTMLElement, point: Point): boolean => {
    const tab = caret.querySelector(".collaboration-caret__tab");
    const label = caret.querySelector(".collaboration-caret__label");
    const isLabelShown =
      caret.dataset["labelOpen"] !== undefined &&
      caret.dataset["labelDismissed"] === undefined;

    return (
      (tab !== null && isPointInBox(point, tab.getBoundingClientRect())) ||
      (isLabelShown &&
        label !== null &&
        isPointInBox(point, label.getBoundingClientRect()))
    );
  };

  const findHovered = (point: Point): HTMLElement | null => {
    if (
      hovered !== null &&
      root.contains(hovered) &&
      hovered.matches(LINE_CARET_SELECTOR) &&
      isOverCaret(hovered, point)
    ) {
      return hovered;
    }

    for (const caret of root.querySelectorAll<HTMLElement>(
      LINE_CARET_SELECTOR,
    )) {
      if (isOverCaret(caret, point)) {
        return caret;
      }
    }

    return null;
  };

  const leave = (): void => {
    clearTimeout(openTimer);

    if (hovered !== null) {
      closeCaretLabel(hovered);
      hovered = null;
    }
  };

  return {
    move: (point): void => {
      const caret = findHovered(point);

      if (caret === hovered) {
        return;
      }

      leave();

      if (caret !== null) {
        hovered = caret;
        openTimer = setTimeout(() => {
          if (
            hovered === caret &&
            root.contains(caret) &&
            caret.dataset["placement"] === "line"
          ) {
            caret.dataset["labelOpen"] = "";
          }
        }, CARET_LABEL_OPEN_DELAY);
      }
    },
    leave,
    dismiss: (): void => {
      clearTimeout(openTimer);

      if (hovered !== null) {
        hovered.dataset["labelDismissed"] = "";
      }

      dismissOpenCaretLabels(root);
    },
    destroy: (): void => {
      clearTimeout(openTimer);
    },
  };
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
  // Above the line; below it (the first line of a container); no room
  // either way (a one-line code block, a one-row table): a tab on the caret,
  // the name over the line only on hover.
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

// The box a container's content occupies, in viewport coordinates: its
// on-screen box moved back by the scroll offsets and as large as its own
// client area or its first child (a wide table, the code), whichever is
// larger. A caret moves with the content when the container scrolls, so a
// scroll changes neither side of the comparison: a label measured at the
// top of the view does not stay "below" after the page scrolls on.
const getScrollContentBox = (container: HTMLElement): Box => {
  const rect = container.getBoundingClientRect();
  const child = container.firstElementChild?.getBoundingClientRect();
  const top = rect.top + container.clientTop - container.scrollTop;
  const left = rect.left + container.clientLeft - container.scrollLeft;

  return {
    top,
    left,
    bottom: top + Math.max(container.clientHeight, child?.height ?? 0),
    right: left + Math.max(container.clientWidth, child?.width ?? 0),
  };
};

// Writes a label's place, touching only an attribute whose value changed.
const writeCaretLabelPlacement = (
  caret: HTMLElement,
  { placement, align }: CaretLabelPlacement,
): void => {
  if (caret.dataset["placement"] !== placement) {
    caret.dataset["placement"] = placement;
  }

  if (caret.dataset["align"] !== align) {
    caret.dataset["align"] = align;
  }
};

// Every caret label placed after each redraw (getCaretLabelPlacement); the
// carets inside a table or a code block against that, the rest against the
// page's scroll area (`getPageScroller`, which the plugin view caches). All
// carets are measured first and written after, so a write never forces the
// next caret's read to lay the page out again. Attribute changes inside a
// widget are not ProseMirror's to observe.
const placeCaretLabels = (
  root: HTMLElement,
  getPageScroller: () => HTMLElement | null,
): void => {
  const placements: [HTMLElement, CaretLabelPlacement][] = [];

  for (const caret of root.querySelectorAll<HTMLElement>(
    ".collaboration-caret",
  )) {
    const label = caret.querySelector<HTMLElement>(
      ".collaboration-caret__label",
    );
    const container =
      caret.closest<HTMLElement>(".tableWrapper, pre") ?? getPageScroller();

    if (label !== null && container !== null) {
      placements.push([
        caret,
        getCaretLabelPlacement({
          caret: caret.getBoundingClientRect(),
          label: { height: label.offsetHeight, width: label.offsetWidth },
          container: getScrollContentBox(container),
        }),
      ]);
    }
  }

  for (const [caret, placement] of placements) {
    writeCaretLabelPlacement(caret, placement);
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
        view: (view): PluginView => {
          // Found on first use: the view is created before React moves it
          // into the page. Found again if the editor was moved since.
          let pageScroller: HTMLElement | null = null;
          const getPageScroller = (): HTMLElement | null => {
            if (pageScroller?.contains(view.dom) !== true) {
              pageScroller = getScrollParent(view.dom);
            }

            return pageScroller;
          };

          // The pointer over the editor: the tabs and names it is on. A
          // press cancels a pending name, closes the opened ones and goes
          // on to the text as it is, neither prevented nor stopped.
          const hover = createCaretLabelHover(view.dom);
          // On the document, not the editor: the pointer can rest on a
          // caret while focus is elsewhere. Captured, so a handler that
          // stops Escape's propagation does not keep the name open.
          const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
              hover.dismiss();
            }
          };
          const onPointerMove = (event: PointerEvent): void => {
            hover.move({ x: event.clientX, y: event.clientY });
          };
          const onPointerLeave = (): void => {
            hover.leave();
          };
          const onPointerDown = (): void => {
            hover.dismiss();
          };

          document.addEventListener("keydown", onKeyDown, true);
          view.dom.addEventListener("pointermove", onPointerMove);
          view.dom.addEventListener("pointerleave", onPointerLeave);
          view.dom.addEventListener("pointerdown", onPointerDown, true);

          return {
            update: (): void => {
              if (view.dom.querySelector(".collaboration-caret") !== null) {
                placeCaretLabels(view.dom, getPageScroller);
              }
            },
            destroy: (): void => {
              document.removeEventListener("keydown", onKeyDown, true);
              view.dom.removeEventListener("pointermove", onPointerMove);
              view.dom.removeEventListener("pointerleave", onPointerLeave);
              view.dom.removeEventListener("pointerdown", onPointerDown, true);
              hover.destroy();
            },
          };
        },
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
  createCaretLabelHover,
  dismissOpenCaretLabels,
  getCaretLabelPlacement,
  getCollaborationSelectionAttributes,
  getDocumentCollaborationCaret,
  getScrollContentBox,
  renderCollaborationCaret,
  writeCaretLabelPlacement,
};
