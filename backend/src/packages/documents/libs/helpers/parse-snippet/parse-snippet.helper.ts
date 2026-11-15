import { type DocumentSnippetDto } from "@shared/index";

// The marks `ts_headline` puts round a match (ADR-0018, decision 7): private
// use characters, removed from the stored text beforehand, so they never
// occur in it.
const SNIPPET_START_MARK = "";
const SNIPPET_STOP_MARK = "";

// A `ts_headline` answer as `{ text, matches }`: the marks are removed and
// each pair becomes a `[start, end)` range in UTF-16 units of the text left.
// `null` when no match is marked (the headline is then only the text's
// beginning) or the text is blank.
const parseSnippet = (headline: string): DocumentSnippetDto | null => {
  let text = "";
  let start: null | number = null;
  const matches: [number, number][] = [];

  for (const char of headline) {
    if (char === SNIPPET_START_MARK) {
      start = text.length;
    } else if (char === SNIPPET_STOP_MARK) {
      if (start !== null && text.length > start) {
        matches.push([start, text.length]);
      }

      start = null;
    } else {
      text += char;
    }
  }

  if (matches.length === 0 || text.trim() === "") {
    return null;
  }

  return { text, matches };
};

export { parseSnippet, SNIPPET_START_MARK, SNIPPET_STOP_MARK };
