import { TEXT_ALIGNMENTS, type TextAlignment } from "@shared/index";
import { TextAlign } from "@tiptap/extension-text-align";

type StoredAlignment = Exclude<TextAlignment, "left">;

// The alignments stored as a value; left is the default, stored as none.
const getStoredAlignment = (value: unknown): StoredAlignment | null => {
  return value === "center" || value === "right" ? value : null;
};

// Tiptap's text alignment on paragraphs and headings, wherever they are
// (lists, checklists, quotes too), with the default kept as no value
// (ADR-0009, decision 3 and its 2026-09-30 note). Tiptap wrote "left" for a
// pasted text-align: left and for Mod-Shift-L; here both are no alignment,
// as the documents API stores it, so the editor never holds "left". A
// pasted "justify" or any other value is no alignment too, and
// Mod-Shift-J does nothing: "justify" is not among the alignments.
// (Mod-Shift-E and Mod-Shift-R, center and right, are Tiptap's own.)
const DocumentTextAlign = TextAlign.extend({
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element: HTMLElement): StoredAlignment | null =>
              getStoredAlignment(element.style.textAlign),
            renderHTML: (
              attributes: Record<string, unknown>,
            ): { style?: string } => {
              const textAlign = getStoredAlignment(attributes["textAlign"]);

              return textAlign === null
                ? {}
                : { style: `text-align: ${textAlign}` };
            },
          },
        },
      },
    ];
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      "Mod-Shift-l": (): boolean => this.editor.commands.unsetTextAlign(),
    };
  },
}).configure({
  types: ["heading", "paragraph"],
  // Without "left", setTextAlign("left") refuses (returns false) instead of
  // writing it; unsetTextAlign() is how a block goes back to the left.
  alignments: TEXT_ALIGNMENTS.filter((value) => value !== "left"),
});

export { DocumentTextAlign };
