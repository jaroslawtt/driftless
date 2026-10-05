import { DocumentNodeType } from "@shared/index";
import { type JSONContent } from "@tiptap/react";

// The document with the empty paragraph StarterKit's TrailingNode keeps at
// its end: when the last block is not a paragraph (a divider, a callout, a
// table, a code block, a list, a heading), one is added after it, so there
// is always a line to type below. TrailingNode adds it on the editor's first
// transaction — the reader's first click — so a document that came without
// it grew by a line then, and that click counted as an edit. The workspace
// hands this to the editor and to the static render before mount instead:
// the line is there from the first frame, and nothing changes on the click.
const addTrailingParagraph = (content: JSONContent): JSONContent => {
  const blocks = content.content ?? [];
  const lastBlock = blocks.at(-1);

  return lastBlock === undefined ||
    lastBlock.type === DocumentNodeType.PARAGRAPH
    ? content
    : {
        ...content,
        content: [...blocks, { type: DocumentNodeType.PARAGRAPH }],
      };
};

export { addTrailingParagraph };
