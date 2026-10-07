import { OrderedList } from "@tiptap/extension-list";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { type Attributes } from "@tiptap/react";
import { hasRemoteChange } from "../helpers/has-remote-change.helper";

// The list styles an <ol type="…"> may name, and the only ones the documents
// API stores (documentContentValidationSchema).
const LIST_STYLE_TYPES = new Set(["1", "a", "A", "i", "I"]);

const DEFAULT_START = 1;

// The largest start the documents API stores: the column is a 32-bit integer.
const MAX_START = 2_147_483_647;

// A start the documents API accepts: a whole number from 1 to MAX_START.
// A number above that range is the largest one; anything else (0, a negative
// number, a fraction, NaN, null) is the list's default, 1.
const normalizeStart = (start: unknown): number => {
  if (typeof start !== "number" || Number.isNaN(start)) {
    return DEFAULT_START;
  }

  if (start > MAX_START) {
    return MAX_START;
  }

  return Number.isInteger(start) && start >= DEFAULT_START
    ? start
    : DEFAULT_START;
};

const normalizeStartPluginKey = new PluginKey("documentOrderedListStart");

// Tiptap's numbered list, with its two attributes kept the way the documents
// API accepts them. Tiptap keeps whatever it is given: <ol start="x"> became
// a start of NaN, <ol type="disc"> a type of "disc", and the input rule
// "99999999999999999999. " a start of 1e20 — and the next save of that
// document was a 422. Here a type other than the five list styles is none,
// and every numbered list in the document, however it got there (pasted
// HTML, an input rule, a command), has its start brought into range by
// normalizeStart after each change.
const DocumentOrderedList = OrderedList.extend({
  addAttributes() {
    const parentAttributes: Attributes = this.parent?.() ?? {};
    const parseType = parentAttributes["type"]?.parseHTML;

    return {
      ...parentAttributes,
      start: {
        default: DEFAULT_START,
        parseHTML: (element: HTMLElement): number => {
          return normalizeStart(
            Number.parseInt(element.getAttribute("start") ?? ""),
          );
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

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    const listType = this.type;

    return [
      ...parentPlugins,
      new Plugin({
        key: normalizeStartPluginKey,
        appendTransaction: (
          transactions,
          _oldState,
          newState,
        ): null | Transaction => {
          // A received change is normalized by the client that made it
          // (hasRemoteChange).
          if (
            !transactions.some((transaction) => transaction.docChanged) ||
            hasRemoteChange(transactions)
          ) {
            return null;
          }

          const { tr } = newState;

          newState.doc.descendants((node, position) => {
            if (node.type !== listType) {
              return;
            }

            const start: unknown = node.attrs["start"];
            const normalized = normalizeStart(start);

            if (normalized !== start) {
              tr.setNodeAttribute(position, "start", normalized);
            }
          });

          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

export { DocumentOrderedList };
