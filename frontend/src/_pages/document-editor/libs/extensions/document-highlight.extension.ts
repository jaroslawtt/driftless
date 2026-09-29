import { type HighlightColor } from "@shared/index";
import { Highlight } from "@tiptap/extension-highlight";
import { isHighlightColor } from "../helpers/helpers";

// What a highlight without a palette key becomes: the "==text==" input rule,
// Mod-Shift-H, and a pasted <mark> of any other colour.
const DEFAULT_HIGHLIGHT_COLOR = "yellow" satisfies HighlightColor;

// Tiptap's highlight, storing a palette key instead of a colour (ADR-0009,
// decision 4). Tiptap's own color attribute keeps whatever it is given —
// a pasted <mark style="background-color: #ff0"> became color "#ff0", the
// next save a 422 — and renders it as an inline background-color. Here the
// only colour read from HTML is a palette key in data-color, anything else
// is yellow, and the mark renders data-color alone: globals.css paints it
// from the --highlight-<key> tokens.
const DocumentHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: DEFAULT_HIGHLIGHT_COLOR,
        parseHTML: (element: HTMLElement): HighlightColor => {
          const color = element.getAttribute("data-color");

          return isHighlightColor(color) ? color : DEFAULT_HIGHLIGHT_COLOR;
        },
        renderHTML: (
          attributes: Record<string, unknown>,
        ): { "data-color": HighlightColor } => {
          const color = attributes["color"];

          return {
            "data-color": isHighlightColor(color)
              ? color
              : DEFAULT_HIGHLIGHT_COLOR,
          };
        },
      },
    };
  },

  // The commands take any string as a colour; the documents API takes only
  // a palette key. setHighlight({ color: "#ff0" }) would put "#ff0" in the
  // document and every later save would be a 422, so the colour is brought
  // to a palette key here, whoever calls them.
  addCommands() {
    const getColor = (
      attributes: { color: string } | undefined,
    ): { color: HighlightColor } => {
      const color = attributes?.color;

      return {
        color: isHighlightColor(color) ? color : DEFAULT_HIGHLIGHT_COLOR,
      };
    };

    return {
      setHighlight:
        (attributes) =>
        ({ commands }): boolean =>
          commands.setMark(this.name, getColor(attributes)),
      toggleHighlight:
        (attributes) =>
        ({ commands }): boolean =>
          commands.toggleMark(this.name, getColor(attributes)),
      unsetHighlight:
        () =>
        ({ commands }): boolean =>
          commands.unsetMark(this.name),
    };
  },
}).configure({ multicolor: true });

export { DocumentHighlight };
