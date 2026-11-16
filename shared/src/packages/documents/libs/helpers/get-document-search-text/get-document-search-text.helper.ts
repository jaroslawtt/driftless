import { DocumentValidationRule } from "../../enums/enums";
import {
  type DocumentBlockNode,
  type DocumentContent,
} from "../../types/types";
import { getInlineText } from "../get-inline-text/get-inline-text.helper";
import { normalizeLine } from "../normalize-line/normalize-line.helper";
import { truncateText } from "../truncate-text/truncate-text.helper";

// The marks of a search snippet (ADR-0018, decision 7) must not occur in
// the text they are placed in.
const SNIPPET_MARKS = /[]/g;

// Printable ASCII in single-spaced words: already what normalizeLine would
// return, and no snippet mark. Most lines of a document are such; skipping
// the three regular expressions keeps the room's write cheap on a 1 MiB
// document (ADR-0018, budget of the room's write).
const PLAIN_LINE = /^(?:[!-~]+(?: [!-~]+)*)?$/;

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

    // The cells' paragraphs, row by row, left to right.
    case "table": {
      return block.content.flatMap((row) =>
        (row.content ?? []).flatMap((cell) => cell.content),
      );
    }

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

const getBlockText = (block: DocumentBlockNode): string => {
  switch (block.type) {
    case "heading":
    case "paragraph": {
      const only = block.content?.length === 1 ? block.content[0] : undefined;

      // The common line is one text node: no array to map and join.
      return only?.type === "text" ? only.text : getInlineText(block.content);
    }

    // Unlike the excerpt, code is searchable (ADR-0018, decision 4).
    case "codeBlock": {
      return (block.content ?? []).map((node) => node.text).join("");
    }

    default: {
      return "";
    }
  }
};

// Cuts to at most `maxLength` UTF-16 units (so at most as many code points),
// back to the last space unless the cut already fell on one, so a word is
// never half in the text. Only a text with no space at all in that window is
// cut by graphemes (`truncateText`): segmenting 200 000 characters costs
// about 15 ms, which the room's write cannot afford on every save.
const cutOnWord = (text: string, maxLength: number): string => {
  const window = text.slice(0, maxLength);

  if (text.charAt(maxLength) === " ") {
    return window.trimEnd();
  }

  const space = window.lastIndexOf(" ");

  return space === -1
    ? truncateText({ value: window, maxLength })
    : window.slice(0, space).trimEnd();
};

// The whole text of the content for full-text search (ADR-0018, decisions 3,
// 4 and 6): every block in document order, the title heading, list items,
// quotes, callouts, table cells and code included, blocks joined by a space
// and whitespace collapsed, NFC, without the snippet marks U+E000 / U+E001.
// Longer than SEARCH_TEXT_MAX_LENGTH UTF-16 units, it is cut on a word.
const getDocumentSearchText = (content: DocumentContent): string => {
  const { SEARCH_TEXT_MAX_LENGTH: maxLength } = DocumentValidationRule;
  const stack = [...content.content].reverse();
  const lines: string[] = [];
  let length = 0;

  // The walk stops once the text is long enough to be cut: a large document
  // is not read to its end (the room's write runs this on every save).
  for (
    let block = stack.pop();
    block !== undefined && length <= maxLength;
    block = stack.pop()
  ) {
    const blockText = getBlockText(block);
    // NFC per line: a space separates lines, so nothing composes across
    // them, and `length` is the final one.
    const line = PLAIN_LINE.test(blockText)
      ? blockText
      : normalizeLine(blockText.replace(SNIPPET_MARKS, " ")).normalize("NFC");

    if (line !== "") {
      lines.push(line);
      // The joining space counts too.
      length += line.length + 1;
    }

    if (block.type !== "paragraph" && block.type !== "heading") {
      stack.push(...[...getChildren(block)].reverse());
    }
  }

  const text = lines.join(" ");

  return text.length <= maxLength ? text : cutOnWord(text, maxLength);
};

export { getDocumentSearchText };
