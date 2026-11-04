// The letter on a Recent tile (ADR-0015, decision 4): the first grapheme of
// the title, upper-cased, "U" for a title that has none. A grapheme, not a
// UTF-16 unit: an emoji, a flag or a letter with a combining accent is one
// mark, and cutting it would draw half of one. Upper-cased in "en", not in
// the reader's language: the server draws the tile and the browser hydrates
// it, and the two must not disagree (a Turkish "i" is "İ"). "ß" is "SS".
//
// What the title opens with and cannot be a letter is skipped: spaces, format
// characters (a zero-width space, a byte order mark, a stray joiner) and
// combining marks, which `trim()` leaves and which Intl.Segmenter counts as a
// grapheme of their own, so the tile would show nothing or a bare accent. Only
// the start is skipped: a joiner or a variation selector inside an emoji
// sequence stays, so a family or a flag is whole.
const FALLBACK = "U";

const LEADING_NON_LETTERS = /^[\p{Z}\p{Cc}\p{Cf}\p{M}\s]+/u;

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

const getDocumentMonogram = (title: string): string => {
  const graphemes = segmenter.segment(title.replace(LEADING_NON_LETTERS, ""));
  const first = graphemes[Symbol.iterator]().next();

  if (first.done) {
    return FALLBACK;
  }

  return first.value.segment.toLocaleUpperCase("en");
};

export { getDocumentMonogram };
