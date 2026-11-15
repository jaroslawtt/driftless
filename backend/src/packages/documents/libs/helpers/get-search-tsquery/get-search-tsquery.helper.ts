// At most this many words of `q` enter the tsquery (ADR-0018, decision 1).
const SEARCH_WORDS_MAX = 10;

const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

// The `tsquery` text for the words of a user's `q` (ADR-0018, decision 1):
// the words are runs of Unicode letters and digits in lower case, the first
// ten only, each a quoted prefix (`'word':*`), joined with `&`. Nothing
// else of the user's text reaches the string, so no `tsquery` operator can
// be sent. `null` when `q` holds no word (`"++"`): the list then matches by
// `ILIKE` alone. Pass the result as a parameter of `to_tsquery('simple', $)`.
const getSearchTsquery = (q: string): null | string => {
  const words = (q.toLowerCase().match(WORD_PATTERN) ?? []).slice(
    0,
    SEARCH_WORDS_MAX,
  );

  if (words.length === 0) {
    return null;
  }

  return words.map((word) => `'${word}':*`).join(" & ");
};

export { getSearchTsquery, SEARCH_WORDS_MAX };
