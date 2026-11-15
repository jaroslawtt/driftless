// The size of a list row's snippet (ADR-0018, decision 7): `ts_headline`'s
// words around the first match, about 200 characters.
const SnippetRule = {
  MIN_WORDS: 15,
  MAX_WORDS: 30,
} as const;

export { SnippetRule };
