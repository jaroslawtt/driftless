import { type FC, type ReactNode } from "react";
import { type DocumentListItem } from "../../types/types";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  // The text that matched `q` and the `[start, end)` ranges of the matches,
  // in UTF-16 units of the text (ADR-0018, decision 7).
  snippet: NonNullable<DocumentListItem["snippet"]>;
  className?: string;
};

// The ranges in order, overlapping or touching ones joined, cut to the
// text: the answer is checked by its schema, but a drawing never depends on
// that.
const getRanges = ({
  matches,
  text,
}: Properties["snippet"]): [number, number][] => {
  const sorted = matches
    .map(([start, end]): [number, number] => [
      Math.max(0, start),
      Math.min(text.length, end),
    ])
    .filter(([start, end]) => start < end)
    .toSorted((first, second) => first[0] - second[0]);
  const ranges: [number, number][] = [];

  for (const [start, end] of sorted) {
    const last = ranges.at(-1);

    if (last !== undefined && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  return ranges;
};

// How much text may stand before the first match. The backend's fragment is
// up to 30 words around the match (ADR-0018, decision 7), and the card shows
// two lines of a 220px tile, about 80 characters (a match 16 characters in still has its word on the first lines): a match late in the fragment
// would be cut off by the clamp and the highlight never seen.
const LEADING_CONTEXT = 16;

// Starts the text a few characters before the first match, at the next word,
// with an ellipsis; ranges move with it. Nothing changes when the match is
// near the start already.
const trimToFirstMatch = (
  text: string,
  ranges: [number, number][],
): { text: string; ranges: [number, number][] } => {
  const first = ranges[0];

  if (first === undefined || first[0] <= LEADING_CONTEXT) {
    return { text, ranges };
  }

  const from = first[0] - LEADING_CONTEXT;
  const space = text.slice(from, first[0]).search(/\s/);
  const cut = space === -1 ? first[0] : from + space + 1;

  return {
    text: `…${text.slice(cut)}`,
    ranges: ranges.map(([start, end]) => [start - cut + 1, end - cut + 1]),
  };
};

// The excerpt of a document's text that matched the search, drawn in a card
// instead of the document's first lines (ADR-0018, decisions 5 and 7). The
// text is plain: it is cut into React text nodes and `<mark>` elements by
// the ranges, never parsed as HTML, so markup in a document is shown as
// text. Two lines at most, so the text starts near the first match. A screen reader reads the text whole, the marks
// are only a look: the yellow of the editor's highlight under the page's
// text colour (13:1 or more), and in forced colours the system's own
// `Mark` / `MarkText` pair, as `.document-content` does.
const SearchSnippet: FC<Properties> = ({ snippet, className }) => {
  const { text, ranges } = trimToFirstMatch(snippet.text, getRanges(snippet));
  const nodes: ReactNode[] = [];
  let position = 0;

  for (const [start, end] of ranges) {
    if (start > position) {
      nodes.push(text.slice(position, start));
    }

    nodes.push(
      <mark
        key={start}
        className="rounded-[2px] bg-highlight-yellow text-foreground forced-colors:bg-[Mark] forced-colors:text-[MarkText] forced-colors:[forced-color-adjust:none]"
      >
        {text.slice(start, end)}
      </mark>,
    );
    position = end;
  }

  if (position < text.length) {
    nodes.push(text.slice(position));
  }

  return (
    <p
      data-slot="search-snippet"
      className={cn(
        "line-clamp-2 break-words text-[12.5px] leading-normal text-foreground-600",
        className,
      )}
    >
      {nodes}
    </p>
  );
};

export { SearchSnippet };
