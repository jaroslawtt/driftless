// The languages a code block may be in (ADR-0009, decision 5): the only
// values of its `language` attribute the documents API stores. The first
// is the default, stored as itself (not null) and not highlighted. The
// editor registers a grammar for each of these and for no other, so it
// never guesses a language.
const CODE_BLOCK_LANGUAGES = [
  "plaintext",
  "bash",
  "css",
  "diff",
  "go",
  "html",
  "java",
  "javascript",
  "json",
  "markdown",
  "python",
  "rust",
  "sql",
  "typescript",
  "yaml",
] as const;

type CodeBlockLanguage = (typeof CODE_BLOCK_LANGUAGES)[number];

export { CODE_BLOCK_LANGUAGES, type CodeBlockLanguage };
