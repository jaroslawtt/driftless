import { DEFAULT_DOCUMENT_TITLE } from "../../constants/constants";
import { DocumentValidationRule } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentInlineNode,
} from "../../types/types";
import { getInlineText } from "../get-inline-text/get-inline-text.helper";
import { normalizeLine } from "../normalize-line/normalize-line.helper";
import { truncateText } from "../truncate-text/truncate-text.helper";

type Properties = {
  content: DocumentContent;
  // The title the request brought, used when the content has no heading text.
  fallback: string;
};

const normalizeTitle = (value: string): string => {
  // Cut on a grapheme boundary, so neither a surrogate pair nor an emoji
  // sequence is split.
  return truncateText({
    value: normalizeLine(value),
    maxLength: DocumentValidationRule.TITLE_MAX_LENGTH,
  }).trim();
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
