import { type Node } from "@tiptap/pm/model";

type AttachmentInsertPosition = {
  position: number;
  // The position is in front of an empty paragraph the new block takes the
  // place of: "/image" leaves one, typed on an empty line.
  replacesEmpty: boolean;
};

// Where a new image or file block goes for a caret or a drop at `position`:
// before the top-level empty paragraph the caret is in, else after the
// top-level block that holds it. The nodes are top-level blocks, so a caret
// deep in a list or a quote puts them after the whole list or quote.
const getAttachmentInsertPosition = (
  document: Node,
  position: number,
): AttachmentInsertPosition => {
  const $position = document.resolve(
    Math.max(0, Math.min(position, document.content.size)),
  );

  if ($position.depth === 0) {
    return { position: $position.pos, replacesEmpty: false };
  }

  const block = $position.node(1);

  if (block.type.name === "paragraph" && block.content.size === 0) {
    return { position: $position.before(1), replacesEmpty: true };
  }

  return { position: $position.after(1), replacesEmpty: false };
};

export { type AttachmentInsertPosition, getAttachmentInsertPosition };
