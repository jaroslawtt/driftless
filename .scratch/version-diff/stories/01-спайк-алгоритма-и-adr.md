# Code story — version-diff 01: Спайк алгоритма сравнения и ADR-0027: сравнение версий документа (docs)

Kind: pr · Epic: version-diff · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

The epic wants word-level changes shown between two versions of a document, but nobody knew what that costs on a
955 KB document, which library to use, where to run it, or how the markup could stay distinguishable from the
document's own underline, strikethrough and highlight. This ticket measures a throwaway prototype and records the
answers in ADR-0027 so tickets 02-05 do not decide them again. No product code changes.

- Requirement: [Суть](../issues/01-спайк-алгоритма-и-adr.md#суть)

## 2. The work limit is an edit distance, not a product of lengths

Code: `docs/adr/0027-version-diff.md:224-229` · key lines: 225, 227

```md
| Параметр      | Значение          | Смысл                                                               |
| ------------- | ----------------- | ------------------------------------------------------------------- |
| `BLOCK_MAX_D` | 5000              | Предел `D` Myers по блокам одной последовательности (и по окну пар) |
| `WORD_MAX_D`  | 3000              | Предел `D` Myers по токенам одного блока                            |
| `WORD_BUDGET` | 20 000 000        | Предел суммы `D²` по всем блокам документа (≈ 100–130 мс)           |
| Нижняя оценка | `n + m − 2·общих` | Если оценка уже больше `maxD`, Myers не запускается                 |
```

- What it does: caps one block's token edit distance (`WORD_MAX_D`), one sequence's block edit distance
  (`BLOCK_MAX_D`) and the whole document's summed D squared (`WORD_BUDGET`); a cheap multiset lower bound skips
  Myers when the cap is already out of reach. Past a cap, a block is shown as deleted and inserted, with the
  banner "Too many changes to show word by word".
- Why here: the ticket (item 5) asks the ADR to fix the work limit and the fallback text; the spec (decision 6)
  speaks of the product of LCS lengths. Why the product was replaced is in the ADR's text: it does not tell one
  rewritten paragraph from a thousand edits. The numbers come from the prototype run in Node and Chromium.
- Without it: a fully rewritten 150 KB paragraph made jsdiff run 19.7 s without a result and an uncapped Myers
  trace needed about a gigabyte; with the caps the same cases take 50-150 ms.
- Requirement: [Срез работ, item 3](../issues/01-спайк-алгоритма-и-adr.md#срез-работ)
- Risks and test gaps: not recorded for the real implementation; the prototype lacks table cells by position,
  grapheme merging, and the `taskList`, `callout`, `image` and `file` nodes, so ticket 02 repeats the measurement.

## 3. The result model is data, not markup

Code: `docs/adr/0027-version-diff.md:104-108` · key lines: 105, 107

```ts
type DocumentDiff = {
  blocks: DiffBlock[]; // содержимое корня `doc`
  summary: { insertions: number; deletions: number; formatting: number };
  limited: boolean; // сработал предел работы, см. решение 4
};
```

- What it does: `diffDocumentContent` returns blocks of kind equal, insert, delete or modify, a summary, and a
  `limited` flag; the ADR maps all 20 node types to a body (text, children, lines or atom) in a table.
- Why here: the ticket (item 5) lists the result model for all 20 node types; the spec (decision 2) splits
  block level from word level.
- Without it: tickets 02 and 03 would each invent the shape, and the renderer would depend on how the algorithm
  walks the tree.
- Requirement: [Срез работ, item 5](../issues/01-спайк-алгоритма-и-adr.md#срез-работ)
- Risks and test gaps: not recorded.

## 4. A change is told apart by a marker, a double line and a frame

Code: `docs/adr/0027-version-diff.md:282-288` · key lines: 282, 288

```md
- **Знак изменения.** У документа уже есть собственные метки `underline` и `strike` (одинарные,
  сплошные), а `mark` в forced colours уже `Mark` / `MarkText`. Поэтому разметка не опирается ни на
  цвет, ни на одинарную линию:
  - перед куском видимый маркер «+» (вставка) или «−» (удаление) — `::before` с
    `content: "+" / "Inserted: "` и `content: "−" / "Deleted: "`: символ виден, диктор слышит
    альтернативный текст; перед ними обычная форма `content: "+"` как запас для браузера, не знающего
    синтаксис альтернативного текста. **Это отклонение от решения 3 спеки** (там маркер `aria-hidden`
```

- What it does: the ADR text above rules out reliance on colour or a single line; it then picks a visible "+" or "-" with spoken alternative text, a double line, and keeps a
  mandatory border in forced colours, so a change differs from the document's own single underline,
  strikethrough and `mark`.
- Why here: the critic's objection 2 and the spec's decision 3 name this problem; the ADR picks the cues.
  Whether screen readers speak the alternative text of `content` is not recorded: ticket 03 has to check it.
- Without it: an inserted word would look like an underlined one and a deleted word like a struck one for
  readers who cannot tell green from red.
- Requirement: [Срез работ, item 5](../issues/01-спайк-алгоритма-и-adr.md#срез-работ)
- Risks and test gaps: only the build and the Worker were checked here; rendering was not tried in any browser.

## 5. What was deliberately not changed

ADR-0017 is not edited; its decision 7 is refined in the new ADR. No code, no `CLAUDE.md`, no dependency.

## 6. How it was checked

The prototype was run in Node 24.15.0 and headless Chromium 159; a temporary page with a Worker that imports
`shared` through `@shared/*` was built with `next build` and served with `next start`, then removed.

## 7. What review found and what remains

> REJECTED: [med] docs/adr/0027-version-diff.md:215-216 and :246 — the budget text says the worst measured p95 at the limit is 238 ms (and "≤ 240 ms p95" in section 5), but the ADR's own table (:188, "bench, почти всё изменено") shows 268.1 ms p95 in Node, above the stated p95 budget of 250 ms.
> Consider: [low] section 4 replaced spec decision 6 without naming it or marking it for the owner; [low] section 6's CSS alternative-text marker deviates from spec decision 3, untested with a screen reader.

> VERIFIED
> Noted: [low] debt: the "key lines 225, 227" markers of this story's second fragment point at the table separator and `WORD_MAX_D` rather than the budget lines.

The rework set the p95 budget at the limit to ≤ 300 ms with the real worst p95 (268.1 ms Node, 238 ms Chromium), and did both Consider items. What remains: the prototype numbers were not re-measured by review; ticket 02 measures the real implementation, ticket 03 tests the marker with a screen reader.

## Check yourself

1. Why does the ADR bound the edit distance instead of the product of the two lengths?
   Answer: the product is the same for one fully rewritten paragraph and for a thousand edits, so it cannot
   decide when to stop; the edit distance is what Myers' time and memory grow with.
   Lines: docs/adr/0027-version-diff.md:224-229
2. Why must the markup not rely on a background colour or a single line?
   Answer: the document already has single underline and strikethrough marks and a highlight, so a reader who
   cannot see colour could not tell a change from author formatting.
   Lines: docs/adr/0027-version-diff.md:282-288
