import { type DocumentInlineNode } from "../../types/types";

// The text of a paragraph or heading; a line break reads as a space.
const getInlineText = (content: DocumentInlineNode[] | undefined): string => {
  return (content ?? [])
    .map((node) => (node.type === "text" ? node.text : " "))
    .join("");
};

export { getInlineText };
