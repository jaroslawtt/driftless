import { type DocumentInlineNode } from "../../types/types";
import { getMarksSignature } from "./get-marks-signature.helper";

type InlineToken = {
  // What two tokens are compared by: the text, or a line break's own key.
  key: string;
  marks: string;
  text: string;
};

// A word (letters, combining marks, digits, apostrophes), a run of digits, a
// run of whitespace, or one other code point (ADR-0027, decision 2).
const TOKEN_PATTERN = /\p{L}[\p{L}\p{M}\p{N}'’]*|\p{N}+|\s+|[^\p{L}\p{N}\s]/gu;

const LINE_BREAK_KEY = "\u0000break";

// Only text with a character that can join the one before it needs the
// grapheme segmenter: combining marks, joiners, variation selectors,
// emoji modifiers, regional indicators, tags and Hangul jamo.
const NEEDS_SEGMENTER =
  /[\p{M}\p{Join_Control}\u{1100}-\u{11FF}\u{A960}-\u{A97F}\u{D7B0}-\u{D7FF}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}]|\p{Emoji_Modifier}/u;

let segmenter: Intl.Segmenter | null = null;

const getGraphemeBoundaries = (text: string): Set<number> => {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });

  const boundaries = new Set<number>();

  for (const { index } of segmenter.segment(text)) {
    boundaries.add(index);
  }

  boundaries.add(text.length);

  return boundaries;
};

// The inline content of a block as tokens, in code points and never across a
// grapheme: a token that begins inside one is joined to the one before it.
const tokenizeInline = (content: DocumentInlineNode[]): InlineToken[] => {
  const tokens: InlineToken[] = [];
  const starts: number[] = [];
  let offset = 0;
  let plain = "";

  for (const node of content) {
    const marks = getMarksSignature(node.marks);

    if (node.type === "hardBreak") {
      tokens.push({ key: LINE_BREAK_KEY, marks, text: "\n" });
      starts.push(offset);
      plain += "\n";
      offset += 1;
      continue;
    }

    for (const match of node.text.matchAll(TOKEN_PATTERN)) {
      tokens.push({ key: match[0], marks, text: match[0] });
      starts.push(offset + match.index);
    }

    plain += node.text;
    offset += node.text.length;
  }

  if (tokens.length < 2 || !NEEDS_SEGMENTER.test(plain)) {
    return tokens;
  }

  const boundaries = getGraphemeBoundaries(plain);
  const merged: InlineToken[] = [];

  for (const [index, token] of tokens.entries()) {
    const previous = merged.at(-1);

    if (
      previous !== undefined &&
      !boundaries.has(starts[index] as number) &&
      token.key !== LINE_BREAK_KEY &&
      previous.key !== LINE_BREAK_KEY
    ) {
      previous.text += token.text;
      previous.key += token.text;
    } else {
      merged.push({ ...token });
    }
  }

  return merged;
};

export { type InlineToken, tokenizeInline };
