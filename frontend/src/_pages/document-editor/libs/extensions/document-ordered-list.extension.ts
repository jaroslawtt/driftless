import { OrderedList } from "@tiptap/extension-list";
import { type Attributes } from "@tiptap/react";

// The list styles an <ol type="…"> may name, and the only ones the documents
// API stores (documentContentValidationSchema).
const LIST_STYLE_TYPES = new Set(["1", "a", "A", "i", "I"]);

const DEFAULT_START = 1;

// Tiptap's numbered list, with its two attributes read from pasted HTML the
// way the documents API accepts them. Tiptap keeps whatever the HTML says:
// <ol start="x"> became a start of NaN and <ol type="disc"> a type of
// "disc", and the next save of that document was a 422. Here a start that is
// not a whole number is the list's default, 1, and a type other than the
// five list styles is none.
const DocumentOrderedList = OrderedList.extend({
  addAttributes() {
    const parentAttributes: Attributes = this.parent?.() ?? {};
    const parseType = parentAttributes["type"]?.parseHTML;

    return {
      ...parentAttributes,
      start: {
        default: DEFAULT_START,
        parseHTML: (element: HTMLElement): number => {
          const start = Number.parseInt(element.getAttribute("start") ?? "");

          return Number.isSafeInteger(start) ? start : DEFAULT_START;
        },
      },
      type: {
        default: null,
        parseHTML: (element: HTMLElement): null | string => {
          const type: unknown = parseType?.(element);

          return typeof type === "string" && LIST_STYLE_TYPES.has(type)
            ? type
            : null;
        },
      },
    };
  },
});

export { DocumentOrderedList };
