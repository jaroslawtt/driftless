import { type Node } from "@tiptap/pm/model";

// Whether a position is in the document's title: its first line, while that
// line is a heading (the backend takes the title from it). No block is
// inserted there — neither by "/" nor by the toolbar's Insert (ADR-0009,
// decision 6).
const isInDocumentTitle = (document: Node, position: number): boolean => {
  return (
    document.resolve(position).index(0) === 0 &&
    document.firstChild?.type.name === "heading"
  );
};

export { isInDocumentTitle };
