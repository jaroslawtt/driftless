import { DOCUMENT_EXCERPT_MAX_LENGTH } from "../../constants/constants";
import {
  type DocumentBlockNode,
  type DocumentContent,
} from "../../types/types";
import { getInlineText } from "../get-inline-text/get-inline-text.helper";
import { normalizeLine } from "../normalize-line/normalize-line.helper";
import { truncateText } from "../truncate-text/truncate-text.helper";

const ELLIPSIS = "…";

const getChildren = (block: DocumentBlockNode): DocumentBlockNode[] => {
  switch (block.type) {
    case "blockquote":
    case "callout": {
      return block.content;
    }

    case "bulletList":
    case "orderedList":
    case "taskList": {
      return block.content.flatMap((item) => item.content);
    }

    // A table's text is its cells' paragraphs, row by row, left to right
    // (ADR-0009, decision 8), joined like neighbouring paragraphs.
    case "table": {
      return block.content.flatMap((row) =>
        (row.content ?? []).flatMap((cell) => cell.content),
      );
    }

    // A code block is skipped whole (ADR-0009, decision 8): code without
    // its line breaks is unreadable in a list row.
    case "codeBlock":
    case "file":
    case "heading":
    case "horizontalRule":
    case "image":
    case "paragraph": {
      return [];
    }

    default: {
      const exhaustive: never = block;

      return exhaustive;
    }
  }
};

// Plain text of the content for a document list: every paragraph and
// heading in document order except the first heading, which is already the
// title (ADR-0007, decision 2), joined by spaces on one line. Longer than
// DOCUMENT_EXCERPT_MAX_LENGTH code points, it is cut on a code point (an
// emoji never splits in half) and ends with "…".
const getDocumentExcerpt = (content: DocumentContent): string => {
  const stack = [...content.content].reverse();
  const lines: string[] = [];
  let length = 0;
  let isTitleSkipped = false;

  // The walk stops once the text is long enough to be cut: a large document
  // is not read to its end.
  for (
    let block = stack.pop();
    block !== undefined && length <= DOCUMENT_EXCERPT_MAX_LENGTH;
    block = stack.pop()
  ) {
    if (block.type === "heading" && !isTitleSkipped) {
      isTitleSkipped = true;
      continue;
    }

    if (block.type === "heading" || block.type === "paragraph") {
      const line = normalizeLine(getInlineText(block.content));

      if (line !== "") {
        lines.push(line);
        // The joining space counts too.
        length += Array.from(line).length + 1;
      }

      continue;
    }

    stack.push(...[...getChildren(block)].reverse());
  }

  const text = lines.join(" ");
  const cut = truncateText({
    value: text,
    maxLength: DOCUMENT_EXCERPT_MAX_LENGTH,
  });

  return cut === text ? text : `${cut.trimEnd()}${ELLIPSIS}`;
};

export { getDocumentExcerpt };
