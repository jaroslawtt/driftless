# Code story — version-diff

Kind: epic · Epic: version-diff · Language: en

## Start

Before this epic, the version history panel of Driftless could show two saved versions of a document side by side, with nothing marking what differs. On a long document a one-word edit could not be found by eye, and an owner restored a version without knowing what would be lost. The epic adds a "Changes" view: one document with insertions, deletions and formatting changes marked, a summary line, Previous and Next change buttons, and two new entries ("Current document" and "Show changes in this version"). The comparison is a pure function in `shared` (no browser, no database) that uses Myers' algorithm, a standard shortest-edit-script method. ADR-0027 is the decision record (ADR = architecture decision record) that fixes the algorithm, its work limits, where it runs and how the markup looks, for all five tickets. All five PRs are merged, so no ticket is left out.

- Requirement: [Why, and the owner's decisions](spec.md)

## PR #253 · 01 — Spike of the comparison algorithm and ADR-0027

### 1. The work limit is an edit distance, not a product of lengths

Code: `docs/adr/0027-version-diff.md:224-229` · key lines: 225, 227

```md
| Параметр      | Значение          | Смысл                                                               |
| ------------- | ----------------- | ------------------------------------------------------------------- |
| `BLOCK_MAX_D` | 5000              | Предел `D` Myers по блокам одной последовательности (и по окну пар) |
| `WORD_MAX_D`  | 3000              | Предел `D` Myers по токенам одного блока                            |
| `WORD_BUDGET` | 20 000 000        | Предел суммы `D²` по всем блокам документа (≈ 100–130 мс)           |
| Нижняя оценка | `n + m − 2·общих` | Если оценка уже больше `maxD`, Myers не запускается                 |
```

- What it does: caps one block's token edit distance (`WORD_MAX_D`), one sequence's block edit distance (`BLOCK_MAX_D`) and the whole document's summed D squared (`WORD_BUDGET`). A cheap lower bound skips Myers when the cap is already out of reach. Past a cap, a block is shown as deleted and inserted, with the banner "Too many changes to show word by word".
- Why here: the ticket asks the ADR to fix the work limit and the fallback text. The spec spoke of the product of two lengths; the ADR replaced it because that product is the same for one rewritten paragraph and for a thousand edits.
- Without it: a fully rewritten 150 KB paragraph made the prototype library run 19.7 s with no result, and an uncapped Myers trace needed about a gigabyte. With the caps the same cases take 50-150 ms.
- Requirement: [Slice of work, item 3](issues/01-спайк-алгоритма-и-adr.md#срез-работ)
- Risks and test gaps: the first review rejected the ADR because its p95 budget (250 ms) was below its own worst measured p95 (268 ms in Node). The rework set the budget at the limit to 300 ms and named the real figure. The prototype lacked several node types, so ticket 02 measured again.

### 2. A change is told apart by a marker, a double line and a frame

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

- What it does: rules out relying on colour or a single line. It picks a visible "+" or "−" sign, a double line and a frame in forced colours (the browser mode that replaces all colours), so a change differs from the document's own single underline, strikethrough and highlight.
- Why here: the critic's objection and the spec's decision 3 name this problem. The ADR chose a CSS alternative-text variant and marked it as a deviation. Ticket 03 later used the spec's variant instead.
- Without it: an inserted word would look like an underlined one and a deleted word like a struck one for readers who cannot tell green from red.
- Requirement: [Slice of work, item 5](issues/01-спайк-алгоритма-и-adr.md#срез-работ)
- Risks and test gaps: only the build and a Worker were checked; nothing was rendered in a browser and no screen reader was tried.

## PR #255 · 02 — `diffDocumentContent` and its result model (shared)

### 3. A new node type cannot be forgotten

Code: `shared/src/packages/documents/libs/helpers/diff-document-content/get-node-shape.helper.ts:89-95` · key lines: 90

```ts
    default: {
      const exhaustive: never = node;

      return exhaustive;
    }
  }
};
```

- What it does: `getNodeShape` is the one place that says how each of the 20 node types takes part in a comparison (text, children, lines or atom). Its `default` assigns the node to `never`, so a node type added to the schema without a branch is a `tsc` (TypeScript compiler) error. `getMarksSignature` does the same for marks.
- Why here: the ticket asks for an exhaustive `switch` over all node types and marks, as `contentToMarkdown` already has.
- Without it: a new node would be compared as if it were something else, and nobody would notice.
- Requirement: [Slice of work, item 2](issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: the compiler proves a branch exists, not that it is right; each node has a test of its own for that.

### 4. The work limit stops Myers before it starts and while it runs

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

- What it does: after the common start and end are cut off, a cheap lower bound (`n + m` minus twice the shared elements) decides whether Myers can finish within `maxD` at all. If not, it returns `null` at once, and the caller shows the block as replaced and sets `limited`.
- Why here: ADR-0027, decision 4, replaces the product-of-lengths limit with the edit distance and this lower bound.
- Without it: a fully rewritten paragraph would run Myers up to its limit for nothing, and the trace memory grows with `D` squared.
- Requirement: [Slice of work, item 5](issues/02-функция-сравнения-в-shared.md#срез-работ)
- Risks and test gaps: tests set small limits through `limits`; the 955 KB cases live in the benchmark only. Review noted that a null attribute and a missing one read as equal, so "alt empty" against "no alt" can show as a formatting change: noise, never a hidden change.

## PR #257 · 03 — Changes view in the version preview (frontend)

### 5. A late result never applies

Code: `frontend/src/_pages/document-editor/libs/hooks/use-document-version-diff.hook.ts:82-98` · key lines: 83, 94, 95

```ts
    return () => {
      isCurrent = false;

      if (frame !== null) {
        cancelAnimationFrame(frame);
      }

      clearTimeout(timer);
    };
  }, [before, after]);

  return settled !== null &&
    settled.before === before &&
    settled.after === after
    ? settled.diff
    : { status: "computing" };
};
```

- What it does: `useDocumentVersionDiff` computes the diff on the main thread after "Comparing…" was drawn. The cleanup cancels the pending frame and timer, and the returned value is the stored result only while it was made for the two contents now asked for.
- Why here: ADR-0027 decision 5 asks for the main thread and for a late answer (the preview closed, the selection changed) to be dropped.
- Without it: a slow result for the previous pair would replace the newer pair's changes.
- Requirement: [Slice of work, item 5](issues/03-разметка-изменений-в-просмотре.md#срез-работ)
- Risks and test gaps: identity is by object reference, so the caller must hand the same content objects on each render. The unmount case has a test that only checks nothing throws.

### 6. An inserted or deleted piece is `ins` / `del` with a sign and a word for the screen reader

Code: `frontend/src/_pages/document-editor/libs/components/static-document-content/static-document-content.tsx:58-77` · key lines: 61, 66, 67

```tsx
const DiffPiece: FC<DiffPieceProperties> = ({ kind, mark, children }) => {
  const { label, sign, Tag } = DIFF_PIECES[kind];
  const change: unknown = mark.attrs["change"];

  return (
    <Tag
      data-diff={kind}
      {...(typeof change === "number" ? { "data-change": change } : {})}
    >
      {mark.attrs["first"] === true && (
        <>
          <span className="diff-sign" aria-hidden="true">
            {sign}
          </span>
          <span className="sr-only">{label}</span>
        </>
      )}
      {children}
    </Tag>
  );
```

- What it does: `DiffPiece` draws the `diffInsert` and `diffDelete` marks as `<ins>` and `<del>` with a `data-change` number. On the first piece of a run it adds a visible "+" or "−" (hidden from screen readers) and the screen-reader-only text "Inserted: " or "Deleted: ".
- Why here: the static renderer of Tiptap accepts no sibling next to a mark's content in `renderHTML`, so a `markMapping` draws it. This is the spec's variant, not the ADR's CSS alternative text.
- Without it: a change would be told by a line style alone, which the author's own underline and strike can imitate.
- Requirement: [Slice of work, item 2](issues/03-разметка-изменений-в-просмотре.md#срез-работ)
- Risks and test gaps: not checked with a screen reader. The marks exist only in the preview's extension list, never in the editor, schema or backend. Forced colours were not rendered in a browser here.

## PR #259 · 04 — "Compare with current document" and "Show changes in this version" (frontend)

### 7. The previous version is asked of the server, and a late answer is dropped

Code: `frontend/src/_pages/document-editor/libs/hooks/use-document-version-history.hook.ts:389-409` · key lines: 401, 407

```ts
  const showPrevious = useCallback(
    async (historySequence: number): Promise<void> => {
      const current = epoch.current;

      compareToken.current += 1;

      const mine = compareToken.current;

      resetCompare();
      setCompareSource("previous");
      setPrevious({ status: "asking" });

      const result = await documentVersionsListAction(
        documentId,
        String(historySequence),
        1,
      );

      if (current !== epoch.current || mine !== compareToken.current) {
        return;
      }
```

- What it does: `showPrevious` takes a new token for the second side, resets it and asks for one version before this history sequence (`pageSize=1`). The answer is used only if both the hook's `epoch` (a counter bumped when the panel or document goes away) and the token are unchanged.
- Why here: the loaded page has no neighbour for its newest version, and a viewer's `historyFloor` (the oldest version they may read) is applied only by the server.
- Without it: the newest version of a loaded page would have no pair, and a late answer would overwrite the comparison the user chose next. A test fails when the token check is removed.
- Requirement: [Slice of work, items 2-3](issues/04-сравнение-с-текущим-и-предыдущей.md#срез-работ)
- Risks and test gaps: the frontend test checks only that an empty answer is explained and no content is requested. Review noted that the "Current document" time label is in UTC while version labels are local, and that the toolbar wraps onto four rows in the sheet.

### 8. The current document is read from the Y.Doc and checked

Code: `frontend/src/_pages/document-editor/libs/helpers/get-current-document-content.helper.ts:20-44` · key lines: 26, 32, 38

```ts
const getCurrentDocumentContent = (
  document: Doc,
): CurrentDocumentContent | null => {
  try {
    const parsed = documentContentValidationSchema.safeParse(
      repairDocumentContent(
        yXmlFragmentToDocumentContent(
          document.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
        ),
      ),
    );

    if (!parsed.success) {
      return null;
    }

    const sanitized = documentContentValidationSchema.safeParse(
      sanitizeDocumentContent(parsed.data),
    );

    return sanitized.success ? sanitized.data : null;
  } catch {
    return null;
  }
};
```

- What it does: reads the page's Y.Doc (the live shared document) as JSON, repairs it as the room would, checks it with the shared content schema, sanitizes it and checks again. Anything that fails or throws is `null`.
- Why here: it follows the same four steps as `buildDocumentCopy`, and no request is made. This tab's unsent changes are included on purpose.
- Without it: a Y.Doc the schema refuses would reach the diff.
- Requirement: [Slice of work, item 1](issues/04-сравнение-с-текущим-и-предыдущей.md#срез-работ)
- Risks and test gaps: only an unknown element is simulated as a failing Y.Doc. The review also found that `pnpm e2e:history` was red after ticket 03, which ticket 05 had to fix.

## PR #261 · 05 — Epic check: `pnpm e2e:version-diff`, browser timing, `CLAUDE.md`

### 9. The browser timer starts at the click and stops two frames after the markup

Code: `e2e/version-diff/version-diff-timing.e2e.ts:86-100` · key lines: 87, 90, 93

```ts
const arm = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const w = window as unknown as Arm;

    w.__t = null;
    w.__done = new Promise<number>((resolve) => {
      const observer = new MutationObserver(() => {
        if (w.__t === null) return;
        const section = document.querySelector("section[aria-label^=Changes]");
        const summary = section?.querySelector("[role=status]");
        const body = section?.querySelector(".document-diff");

        if (
          summary !== null &&
          summary !== undefined &&
```

- What it does: `arm` runs inside the page and prepares a promise. A `MutationObserver` waits until a summary and a non-empty diff body exist, but only after the start time was set, and the second animation frame then resolves with the time since the pointer release.
- Why here: ADR-0027's budget was measured only for the function. This measures the whole page, including building the Tiptap JSON and drawing 7300 blocks, which is the larger part (about 260 ms against 18 ms for a one-word edit).
- Without it: the cost of drawing would stay unmeasured. It later showed a fully rewritten 955 KB document takes about 3.5 s to draw.
- Requirement: [Slice of work, item 2](issues/05-проверка-эпика.md#срез-работ)
- Risks and test gaps: a laptop with other work running; 10 runs per scenario, so p95 is close to the maximum; `next dev`, not a production build.

### 10. A viewer who joined later sees only the history from the join on

Code: `e2e/version-diff/version-diff.e2e.ts:380-386` · key lines: 382, 383, 384

```ts

  await expect(viewerVersions).toContainText("After join");
  await expect(viewerVersions).not.toContainText("Draft one");
  await expect(viewerVersions).not.toContainText("Draft two");
  await expect(viewerVersions).not.toContainText("Starting version");
  await openVersion(viewerPage, /^After join/);
  await viewerPage.getByRole("combobox", { name: "Compare with" }).click();
```

- What it does: after the owner names "After join", the viewer's list must hold it and none of the earlier versions, including the starting one.
- Why here: the new "Compare with" entries must respect the viewer's `historyFloor`; the rule itself is ADR-0017's.
- Without it: nothing in a browser would show that the floor reaches the new entries and the earliest-version message.
- Requirement: [Slice of work, item 1](issues/05-проверка-эпика.md#срез-работ)
- Risks and test gaps: an automatic point between the join and the named version would be visible too; none appeared.

### 11. The history e2e follows the new default view

Code: `e2e/history/history-restore.e2e.ts:226-233` · key lines: 229, 233

```ts
  await ownerPage.getByRole("combobox", { name: "Compare with" }).click();
  await ownerPage.getByRole("option", { name: /Starting version/ }).click();
  // "Compare with" opens the Changes view (ADR-0027); the two columns are
  // behind "Side by side".
  await expect(
    ownerPage.getByRole("region", { name: "Changes between versions" }),
  ).toBeVisible();
  await ownerPage.getByRole("button", { name: "Side by side" }).click();
```

- What it does: after "Compare with" the test expects the "Changes between versions" region and presses "Side by side" before counting the two articles.
- Why here: ticket 03 made "Changes" the default, which silently broke this test. Ticket 04's review named it for ticket 05.
- Without it: `pnpm e2e:history` stays red at the two-articles line.
- Requirement: [Why, and the owner's decisions](spec.md)
- Risks and test gaps: the Changes view itself is not asserted in the history scenario; the new e2e covers it. The first review of this PR also rejected a `CLAUDE.md` row spliced into the middle of a sentence; the rework restored it.

## 12. Seams between tickets

Each ticket left something for the next one. Ticket 01 answered the open forks (algorithm, limits, main thread, markup) so tickets 02 to 05 would not decide them again. Ticket 02 left the pure function and its result model; ticket 03 drew it and its marks. Ticket 04 added two entries on top of that view. Ticket 03 also broke `pnpm e2e:history` without knowing, because that run is outside the gate; ticket 04's review noticed it and ticket 05 fixed it. Ticket 05 measured the whole thing in a browser and found two debts that nobody fixed.

- 01 → 02: the ADR's result model, the edit-distance limits and the lower bound · done: yes
- 01 → 03: the markup rules (sign, double line, forced-colours frame) and the main-thread decision · done: yes
- 02 → 03: `diffDocumentContent` and its `DocumentDiff` model, which the view turns into marked Tiptap JSON · done: yes
- 03 → 04: the Changes view and the hook that takes a second side, to which "Current document" and "Show changes in this version" were added · done: yes
- 03 → 05: the default view change that broke `pnpm e2e:history`, fixed in ticket 05 · done: yes
- 04 → 05: the review finding that `e2e:history` expected two columns after "Compare with" · done: yes
- 01 → 05: the ADR's time budget, measured in a browser for the whole page, not only the function · done: yes
- 03 → 05: in forced colours the deletion "−" sign stays red (`globals.css` around line 527), a debt only noted · done: no — noted in the review as outside the diff, not fixed
- 02 → 05: drawing a fully rewritten 955 KB document takes about 3.5 s in the browser, a debt recorded in the ticket's result · done: no — recorded, not fixed in a check-only ticket

## Summary

The epic is finished. "Compare with" now opens a Changes view: one document with insertions, deletions and formatting changes marked by a sign, a double line and a frame, a summary line and Previous and Next change buttons, with "Side by side" kept behind a switch. The comparison is a pure function in `shared` that cannot silently miss a new node type and stops itself at ADR-0027's work limits. Two entries were added: "Current document" (read from the live Y.Doc) and "Show changes in this version" (asked from the server, so a viewer's floor applies). Review rejected tickets 01 and 05 in a first round (a p95 budget below the measured p95; a table row spliced into a sentence of `CLAUDE.md`); both were fixed and verified. Two debts remain open: the red "−" sign in forced colours, and the slow draw of a fully rewritten 955 KB document.

## Check

- Ticket 01: a prototype run in Node 24 and headless Chromium; the ADR's figures come from it.
- Ticket 02: unit tests of the diff function (37), `bench:document-diff` in Bun and Node, `pnpm lint`, `typecheck`, `test` and gate `fast` all exit 0.
- Tickets 03 and 04: frontend unit tests with fake actions, gate `fast` exit 0, a manual run in a real browser with screenshots.
- Ticket 05: `pnpm e2e:version-diff` (functional and timing scenarios, owner and viewer) and `pnpm e2e:history`, both exit 0, plus lint, typecheck, tests and gate `fast`.
- Not verified: a screen reader, Safari, Firefox, forced colours rendered in a browser, a production build timing.

## Check yourself

1. Why does the ADR bound the edit distance instead of the product of the two lengths?
   - Answer: the product is the same for one fully rewritten paragraph and for a thousand edits, so it cannot decide when to stop. The edit distance is what Myers' time and memory grow with.
   - Lines: `docs/adr/0027-version-diff.md:224-229`
2. Why does `showPrevious` compare its token again after the `await`, when the `epoch` is already checked?
   - Answer: the epoch changes only when the panel or the document goes away. Choosing another entry changes only the token, and without the check a late answer would replace the newer choice.
   - Lines: `frontend/src/_pages/document-editor/libs/hooks/use-document-version-history.hook.ts:389-409`
3. Why did `pnpm e2e:history` go red without any gate noticing?
   - Answer: ticket 03 made "Changes" the default view, and the e2e run is outside `pnpm test` and the gate, so nothing ran it until ticket 04's review noticed.
   - Lines: `e2e/history/history-restore.e2e.ts:226-233`
