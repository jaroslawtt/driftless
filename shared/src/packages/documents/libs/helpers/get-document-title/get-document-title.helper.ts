import { DEFAULT_DOCUMENT_TITLE } from "../../constants/constants";
import { DocumentValidationRule } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentInlineNode,
} from "../../types/types";

type Properties = {
  content: DocumentContent;
  // The title the request brought, used when the content has no heading text.
  fallback: string;
};

// Control characters and every run of whitespace become one space: a title
// is one line of text in a list.
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_OR_WHITESPACE = /[\s\u0000-\u001F\u007F]+/g;

// Invisible format characters (zero-width space and joiners, BOM, direction
// marks) are removed: a title made only of them would look empty.
const FORMAT_CHARACTERS = /\p{Cf}/gu;

const normalizeTitle = (value: string): string => {
  const line = value
    .replace(FORMAT_CHARACTERS, "")
    .replace(CONTROL_OR_WHITESPACE, " ")
    .trim();

  // Cut by code points, so a surrogate pair is never split in half.
  return Array.from(line)
    .slice(0, DocumentValidationRule.TITLE_MAX_LENGTH)
    .join("")
    .trim();
};

const getInlineText = (content: DocumentInlineNode[] | undefined): string => {
  return (content ?? [])
    .map((node) => (node.type === "text" ? node.text : " "))
    .join("");
};

// The first heading in document order, blocks inside quotes and lists
// included; null when there is none.
const findFirstHeading = (
  blocks: DocumentBlockNode[],
): DocumentInlineNode[] | null | undefined => {
  const stack = [...blocks].reverse();

  for (let block = stack.pop(); block !== undefined; block = stack.pop()) {
    if (block.type === "heading") {
      return block.content;
    }

    const children: DocumentBlockNode[] =
      block.type === "blockquote"
        ? block.content
        : block.type === "bulletList" || block.type === "orderedList"
          ? block.content.flatMap((item) => item.content)
          : [];

    stack.push(...[...children].reverse());
  }

  return null;
};

// The title stored next to the content (ADR-0007, decision 2): the text of
// the first heading, else the title the request brought, else "Untitled".
const getDocumentTitle = ({ content, fallback }: Properties): string => {
  const heading = findFirstHeading(content.content);
  const fromHeading =
    heading === null ? "" : normalizeTitle(getInlineText(heading));

  if (fromHeading !== "") {
    return fromHeading;
  }

  const fromRequest = normalizeTitle(fallback);

  return fromRequest === "" ? DEFAULT_DOCUMENT_TITLE : fromRequest;
};

export { getDocumentTitle };
