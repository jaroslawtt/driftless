// The choices of the toolbar's block-type menu, in menu order: the Tiptap
// node each one is, and a heading's level (none for the others). A code
// block is one too, so the menu names it while the caret is in one and can
// turn a line into one (ticket rich-text/04).
const BLOCK_TYPES = [
  { value: "paragraph", label: "Paragraph", node: "paragraph", level: null },
  { value: "heading-1", label: "Heading 1", node: "heading", level: 1 },
  { value: "heading-2", label: "Heading 2", node: "heading", level: 2 },
  { value: "heading-3", label: "Heading 3", node: "heading", level: 3 },
  { value: "code-block", label: "Code block", node: "codeBlock", level: null },
] as const;

export { BLOCK_TYPES };
