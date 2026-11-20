# Code story — version-diff 02: `diffDocumentContent` и модель результата (shared)

Kind: pr · Epic: version-diff · Ticket: 02 · PR: - · Language: en

## 1. What was wrong

ADR-0027 decided how two versions of a document should be compared, but there was no code: the epic's UI
(tickets 03-05) had nothing to render. This PR adds the pure function `diffDocumentContent(before, after,
{ limits? })` in `shared`, with the ADR's result model, its work limits, tests, and a benchmark on 955 KB
documents. No UI, no migration, no new dependency.

- Requirement: [Суть](../issues/02-функция-сравнения-в-shared.md#суть)

## 2. A new node type cannot be forgotten

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/get-node-shape.helper.ts:89-95` · key lines: 90

```ts
    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};
```

- What it does: `getNodeShape` is the one place that says how each node type takes part in a comparison
  (text, children, lines, atom). Its `default` assigns the node to `never`, so a node type added to the schema
  without a branch is a `tsc` error. `getMarksSignature` does the same for marks.
- Why here: the ticket (item 2) asks for an exhaustive `switch` over all 20 node types and all marks, as
  `contentToMarkdown` has; the ticket lists the helpers folder in its files.
- Without it: a new node would be compared as if it were something else, and nobody would notice.
- Requirement: [Срез работ, item 2](../issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: the compiler only proves a branch exists, not that it is right; each node has a test of
  its own for that.

## 3. The work limit stops Myers before it starts and while it runs

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/myers-diff.helper.ts:81-97` · key lines: 90, 91

```ts
  if (n > 0 || m > 0) {
    let middle: EditOp[] | null;

    if (n === 0) {
      middle = m <= maxD ? new Array<EditOp>(m).fill(OP_INSERT) : null;
    } else if (m === 0) {
      middle = n <= maxD ? new Array<EditOp>(n).fill(OP_DELETE) : null;
    } else {
      middle =
        getLowerBound(first, second, start, firstEnd, start, secondEnd) > maxD
          ? null
          : runMyers(first, second, start, n, m, maxD, meter);
    }

    if (middle === null) {
      return null;
    }
```

- What it does: after the common start and end are cut off, a cheap lower bound (`n + m` minus twice the shared
  elements) decides whether Myers can finish within `maxD` at all; if not, it returns `null` at once. The caller
  turns `null` into "show the block as replaced" or "pair by position" and sets `limited`.
- Why here: ADR-0027, decision 4, replaces the product-of-lengths limit with the edit distance and this lower
  bound; the numbers `blockMaxD` 5000 and `wordMaxD` 3000 are the ADR's.
- Without it: a fully rewritten paragraph would run Myers up to its limit for nothing, and the trace of a large
  `D` needs memory in proportion to `D` squared.
- Requirement: [Срез работ, item 5](../issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: the tests set small limits through `limits`; the 955 KB cases are in the benchmark only.

## 4. The document pays for every run, including failed ones

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/diff-document-content.helper.ts:81-105` · key lines: 96, 98

```ts
const getWordRunLimit = (context: Context): number => {
  return Math.min(
    context.limits.wordMaxD,
    Math.floor(Math.sqrt(Math.max(0, context.budget))),
  );
};

// Runs Myers over token ids within the word budget: null (and the document
// marked limited) when the distance is over the limit or the budget is spent.
const diffWithinBudget = (
  first: number[],
  second: number[],
  context: Context,
): EditOp[] | null => {
  const meter: WorkMeter = { work: 0 };
  const ops = diffSequences(first, second, getWordRunLimit(context), meter);

  context.budget -= meter.work;

  if (ops === null) {
    context.isLimited = true;
  }

  return ops;
};
```

- What it does: each word or line run is capped by `wordMaxD` and by the square root of what is left of the
  document's budget; the work it did (`D` squared, also for a run that gave up) is taken from the budget. When
  the budget is spent, the remaining blocks are `replaced`.
- Why here: ADR-0027 gives the budget `WORD_BUDGET` 20 000 000 over the sum of `D` squared. Charging failed runs
  too is not in the ADR; it is recorded in the ticket's result as decided without the owner, to confirm.
- Without it: a document of many shuffled paragraphs could spend the capped time in each paragraph, and the sum
  would pass the time budget.
- Requirement: [Срез работ, item 5](../issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: a test spends a tiny budget; the real budget is exercised by the benchmark only.

## 5. A grapheme is never cut

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/tokenize-inline.helper.ts:71-90` · key lines: 79

```ts
  const boundaries = getGraphemeBoundaries(plain);
  const merged: InlineToken[] = [];

  for (const [index, token] of tokens.entries()) {
    const previous = merged.at(-1);

    if (
      previous !== undefined &&
      !boundaries.has(starts[index] as number) &&
      token.key !== LINE_BREAK_KEY &&
      previous.key !== LINE_BREAK_KEY
    ) {
      previous.text += token.text;
      previous.key += token.text;
    } else {
      merged.push({ ...token });
    }
  }

  return merged;
```

- What it does: tokens come from a regular expression over code points; when a token starts inside a grapheme
  (an emoji modifier, a joiner sequence, a flag, a combining accent) it is glued to the one before it. The
  segmenter runs only on text that has such a character.
- Why here: the ticket (item 4) asks for tokens in code points without splitting a grapheme with
  `Intl.Segmenter`. Skipping the segmenter for plain text is a speed choice for the 955 KB budget; the ADR does
  not name it.
- Without it: a skin-tone change would show half an emoji as deleted.
- Requirement: [Срез работ, item 4](../issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: tests cover an emoji with a modifier, a ZWJ family, a flag and an accent; Hangul and tag
  sequences are in the check but not tested.

## 6. What was deliberately not changed

No renderer, no marks `diffInsert` / `diffDelete`, no navigation list of changes (ticket 03), no entry points or
`before=` request (ticket 04). ADR-0027 is not edited; the choices it left open are listed in the ticket's result.

## 7. How it was checked

- `pnpm exec vitest run shared/src/packages/documents/libs/helpers/diff-document-content` exit 0 (37 tests).
- `pnpm lint && pnpm typecheck && pnpm test` exit 0; the gate `fast` exit 0, `[gate] green (fast)`.
- `pnpm --filter @driftless/backend bench:document-diff` exit 0, run in Bun and, bundled, in Node 24.15.0:
  one-word edit 13-32 ms median, 10 % of blocks 24-43 ms, the limit cases 57-120 ms, the worst p95 about 160 ms.
- One backend test (`migration 0005: cascades`) hit a database deadlock in a first full run on the shared
  `driftless_test` and passed alone and in a second full run.

## 8. What review found and what remains

> VERIFIED
> Noted: getAttributesSignature reads null and missing attributes as equal (diff-document-content.helper.ts:65-79): alt "" against no alt shows as a formatting change, noise only; a pair with another canonical string but equal text, marks and attributes is returned as equal (diff-document-content.helper.ts:274-278), no visible change can be hidden.

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/diff-document-content.helper.ts:65-79` · key lines: 65

```ts
// The attributes of a node as a string, null and undefined as missing: the
// default alignment is stored as no attribute and the editor writes null.
const getAttributesSignature = (node: DiffNode): string => {
  if (!("attrs" in node) || node.attrs === undefined) {
    return "";
  }

  const entries = Object.entries(node.attrs).filter(([, value]) => {
    return value !== null && value !== undefined;
  });

  return entries.length === 0
    ? ""
    : canonicalize(Object.fromEntries(entries), new WeakMap());
};
```

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/diff-document-content.helper.ts:274-278` · key lines: 274

```ts
  // Equal text, marks and attributes under another canonical string (a key
  // the schema treats as a default): nothing a reader could see.
  if (!formatting && isUnchanged(result.body)) {
    return { kind: "equal", node: after };
  }
```

What remains: review ran the benchmark in Bun only (Node 24 numbers are the implementer's), did not time the 6000-block input separately and ran no mutant; the in-browser measurement on 955 KB is ticket 05's.

## Check yourself

1. Why does a run that gave up still use up the document's budget?
   Answer: its time and memory grow with `D` squared up to the cap even when it returns nothing, so leaving it
   free would let many failing paragraphs pass the time budget.
   Lines: shared/src/packages/documents/libs/helpers/diff-document-content/diff-document-content.helper.ts:96-98
2. Why is the lower bound checked before Myers runs?
   Answer: it costs a pass over the elements and, when it is already above `maxD`, shows that no script fits
   the limit, so the expensive search is skipped.
   Lines: shared/src/packages/documents/libs/helpers/diff-document-content/myers-diff.helper.ts:90-92
