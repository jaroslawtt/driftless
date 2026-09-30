import { CODE_BLOCK_LANGUAGES, type CodeBlockLanguage } from "@shared/index";

const DEFAULT_LANGUAGE = CODE_BLOCK_LANGUAGES[0];

// Other names the same languages go by: the short ones typed after "```"
// and the ones other sites put in a pasted <code class="language-…">.
const LANGUAGE_ALIASES: ReadonlyMap<string, CodeBlockLanguage> = new Map([
  ["golang", "go"],
  ["htm", "html"],
  ["js", "javascript"],
  ["jsx", "javascript"],
  ["md", "markdown"],
  ["patch", "diff"],
  ["plain", "plaintext"],
  ["py", "python"],
  ["rs", "rust"],
  ["sh", "bash"],
  ["shell", "bash"],
  ["text", "plaintext"],
  ["ts", "typescript"],
  ["tsx", "typescript"],
  ["txt", "plaintext"],
  ["yml", "yaml"],
  ["zsh", "bash"],
]);

const isCodeBlockLanguage = (value: unknown): value is CodeBlockLanguage => {
  return CODE_BLOCK_LANGUAGES.some((language) => language === value);
};

// The language a code block keeps: one the documents API accepts (ADR-0009,
// decisions 3 and 5), found by its name or a common alias in any letter
// case. Anything else — "cobol", null, a number — is plain text, so a
// pasted or typed language can never make the next save a 422.
const getCodeBlockLanguage = (value: unknown): CodeBlockLanguage => {
  if (isCodeBlockLanguage(value)) {
    return value;
  }

  if (typeof value !== "string") {
    return DEFAULT_LANGUAGE;
  }

  const name = value.trim().toLowerCase();

  if (isCodeBlockLanguage(name)) {
    return name;
  }

  return LANGUAGE_ALIASES.get(name) ?? DEFAULT_LANGUAGE;
};

export { getCodeBlockLanguage };
