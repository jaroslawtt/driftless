// A word has at least one letter or digit. A dash or bullet standing alone
// between spaces is punctuation, not a word.
const WORD_PATTERN = /[\p{L}\p{N}]/u;

// Words in a document's plain text: runs of anything but whitespace that
// contain a letter or digit, so "11:00" and "twice," count once each and a
// lone "—" not at all.
const countWords = (text: string): number => {
  return text.split(/\s+/).filter((token) => WORD_PATTERN.test(token)).length;
};

export { countWords };
