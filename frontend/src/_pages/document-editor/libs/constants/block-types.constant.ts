// The choices of the toolbar's block-type menu, in menu order. A heading
// carries its level; a paragraph has none.
const BLOCK_TYPES = [
  { value: "paragraph", label: "Paragraph", level: null },
  { value: "heading-1", label: "Heading 1", level: 1 },
  { value: "heading-2", label: "Heading 2", level: 2 },
  { value: "heading-3", label: "Heading 3", level: 3 },
] as const;

export { BLOCK_TYPES };
