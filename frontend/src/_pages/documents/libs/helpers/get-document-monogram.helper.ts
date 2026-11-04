// The letter on a Recent tile (ADR-0015, decision 4): the first grapheme of
// the title, upper-cased, "U" for a title that has none. A grapheme, not a
// UTF-16 unit: an emoji, a flag or a letter with a combining accent is one
// mark, and cutting it would draw half of one. Upper-cased in "en", not in
// the reader's language: the server draws the tile and the browser hydrates
// it, and the two must not disagree (a Turkish "i" is "İ"). "ß" is "SS".
const FALLBACK = "U";

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

const getDocumentMonogram = (title: string): string => {
  const first = segmenter.segment(title.trim())[Symbol.iterator]().next();

  if (first.done) {
    return FALLBACK;
  }

  return first.value.segment.toLocaleUpperCase("en");
};

export { getDocumentMonogram };
