import { type CodeBlockLanguage } from "@shared/index";

// What a code block's language is called in its language picker and, for a
// reader, above the code (ADR-0009, decision 5). One entry per language the
// documents API accepts, in the order of CODE_BLOCK_LANGUAGES.
const CODE_BLOCK_LANGUAGE_LABELS = {
  plaintext: "Plain text",
  bash: "Bash",
  css: "CSS",
  diff: "Diff",
  go: "Go",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  markdown: "Markdown",
  python: "Python",
  rust: "Rust",
  sql: "SQL",
  typescript: "TypeScript",
  yaml: "YAML",
} as const satisfies Record<CodeBlockLanguage, string>;

export { CODE_BLOCK_LANGUAGE_LABELS };
