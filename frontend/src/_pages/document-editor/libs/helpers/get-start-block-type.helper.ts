import { type Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import { BLOCK_TYPES } from "../constants/constants";
import { type BlockType } from "../types/types";

// The block-type menu's choice for the block the caret lands in when the
// editor is created: ProseMirror's first cursor position, as a new editor's
// selection is. The toolbar shows it while there is no editor yet, so the
// label does not change on the mount (a document that starts with its
// title read "Paragraph", then "Heading 1"). The same rule as the
// toolbar's own reading of the editor: the first choice whose node (and
// level) the caret's block is, else "paragraph".
const getStartBlockType = (document: Node): BlockType => {
  const block = Selection.atStart(document).$from.parent;
  const level: unknown = block.attrs["level"];
  const current = BLOCK_TYPES.find(({ node, level: typeLevel }) => {
    return (
      block.type.name === node && (typeLevel === null || typeLevel === level)
    );
  });

  return current?.value ?? "paragraph";
};

export { getStartBlockType };
