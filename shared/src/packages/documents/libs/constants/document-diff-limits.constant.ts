// The work limits of diffDocumentContent (ADR-0027, decision 4). They bound
// the edit distance D of one Myers run, not the product of the lengths, so
// one rewritten paragraph and a thousand small edits are told apart.
const DOCUMENT_DIFF_LIMITS = {
  // D of one run over the blocks of one sequence (and over one window of
  // block pairs).
  blockMaxD: 5000,
  // D of one run over the tokens of one block (or the lines of a code block).
  wordMaxD: 3000,
  // The sum of D² over every token and line run of the whole document.
  wordBudget: 20_000_000,
} as const;

type DocumentDiffLimits = {
  -readonly [Key in keyof typeof DOCUMENT_DIFF_LIMITS]: number;
};

export { DOCUMENT_DIFF_LIMITS, type DocumentDiffLimits };
