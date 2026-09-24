const NULL_CHARACTER = "\u0000";

// True when PostgreSQL can store the text in a text or jsonb column: it
// refuses U+0000 in both, and a lone UTF-16 surrogate (which JSON.parse
// accepts) in jsonb. Either would turn a save into a 500 instead of a 422.
const isStorableText = (value: string): boolean => {
  return value.isWellFormed() && !value.includes(NULL_CHARACTER);
};

export { isStorableText };
