# Code story — web-publishing 01: ADR-0029 и прототип публичной страницы: что открыто, лимиты, Корзина, рендер на 955 KB (docs)

Kind: pr · Epic: web-publishing · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

The web-publishing epic opens the first place where the backend answers someone it does not know: a page read
without an account. Before any code, its sixteen decisions needed to be written down with reasons and rejected
alternatives, and one open question (can the public page be a server component, or must it be a client page like
the print page) needed a measurement. This ticket writes ADR-0029, adds clarification sections to ADR-0008,
ADR-0011 and ADR-0022, and records the prototype and database figures. No product code changes.

- Requirement: [Суть](../issues/01-adr-и-прототип-публичной-страницы.md#суть)

## 2. Trash unpublishes for good, and the toast says so in fixed words

Code: `docs/adr/0029-web-publishing.md:77-82` · key lines: 79, 80

```md
**Тексты тостов (дословно).**

- один документ, публикация снята: «Moved to Trash and unpublished»;
- набор, снята хотя бы одна: «N documents moved to Trash, M unpublished» (N ≥ 2, 1 ≤ M ≤ N), например «3 documents moved to Trash, 1 unpublished»;
- ни одной снятой: тексты как сейчас — «Moved to Trash» и «N documents moved to Trash»;
- Undo остаётся (8 секунд, как сейчас) и возвращает документ из Корзины, **но не публикацию**; тост не обещает обратного.
```

- What it does: fixes the exact toast texts for moving a document, or a set, to Trash when a publication was
  removed, keeps the old texts when none was, and says Undo brings the document back but not the publication.
- Why here: the ticket (item 5 of the work) asks for these texts to be written verbatim in the ADR, so ticket 05
  does not invent them; the critic's objection 1 is why `POST /documents/trash` answers `{ unpublishedIds }`.
- Without it: the implementer of ticket 05 would choose the wording, and the front end would have no agreed
  answer from the trash route to tell which documents were published.
- Requirement: [Срез работ, item 5](../issues/01-adr-и-прототип-публичной-страницы.md#срез-работ)
- Risks and test gaps: documents only, nothing runs; ticket 02 and ticket 05 hold the tests of the route and the toast.

## 3. The order of refusals for an anonymous reader

Code: `docs/adr/0029-web-publishing.md:56-56` · key lines: 56

```md
**Порядок отказов:** 404 формы токена (без базы) → 429 адреса → единый 404 публикации (решение 10).
```

- What it does: states that a malformed token costs no database query, then the per-address bucket may answer
  429, and only then does one 404 say "no such page"; the per-token and per-process buckets only warn.
- Why here: the ticket (item 4 of the work) asks for the order of refusals in the ADR; the reason the two wider
  buckets only warn is ADR-0024, decision 7, which the critic's objection 2 cites.
- Without it: a script forging `X-Forwarded-For` could keep one published page, or all of them, answering 429
  for every reader.
- Requirement: [Срез работ, items 3 and 4](../issues/01-adr-и-прототип-публичной-страницы.md#срез-работ)
- Risks and test gaps: the bucket sizes are bounds checked against a read of 9.32 ms median on 955 KB, not
  against real traffic; the product has no analytics.

## 4. What was deliberately not changed

No migration (0024 is only reserved for ticket 02), no backend or frontend code, no `CLAUDE.md`, no `HANDOFF.md`.
The prototype branch (a server page, a client page, a proxy rewrite probe and a throwaway table) is not in the diff.
The server-render path needs 16 import changes from `@tiptap/react` to `@tiptap/core`; the ADR records them for
ticket 04 and does not make them.

## 5. How it was checked

The prototype was built with `pnpm --filter @driftless/frontend build` (exit 1 as is, exit 0 with the imports
changed) and measured in headless Chromium: 10 loads per page after one warm-up. The read of a snapshot was
measured against `driftless_test` with a table that was dropped afterwards. `pnpm lint`, `pnpm typecheck` and
`pnpm test` exit 0 on the branch; the gate result is in the PR report.

## 6. What review found and what remains

> VERIFIED
> Noted: low — docs/adr/0029-web-publishing.md:92-94 decision 12 (headers) gives reasons per header but no rejected alternative, as in the spec itself; low — the snapshot-read and page figures are for a 5 KB fixture (4 918 bytes), not the 3 KB the ticket names, disclosed in the ADR and «Результат»; low — measured on port 3120 instead of 3100/3101, and the route-handler variant of a 429 page was not tried (the ADR records backend 429 plus page 200).
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 191698
> Could not verify: the prototype build and the Chromium / snapshot-read timings were not re-run (the prototype branch is not in the PR); figures checked only for agreement between the ADR and «Результат».

What remains: ticket 04 switches 16 editor files from values of `@tiptap/react` to `@tiptap/core` so the public page builds as a server component; `document-save-provider.test.tsx` failed once under gate load and passed on rerun.

## Check yourself

1. Why does the ADR choose a server component for the public page, although the unchanged code does not build as one?
   Answer: with `@tiptap/react` value imports replaced by `@tiptap/core` it builds, ships 266,516 fewer bytes of
   JavaScript and has no hydration of a 955 KB document; the client page stays as the fallback.
   Lines: `docs/adr/0029-web-publishing.md:104-104`
2. Why can the public page not answer 429, and what answers it instead?
   Answer: a server component sets no status except through `notFound()`, and a proxy rewrite with a status was
   ignored; the backend answers 429, the page shows the message with status 200 and `no-store`.
   Lines: `docs/adr/0029-web-publishing.md:139-139`
3. What does Undo in the Trash toast bring back?
   Answer: the document only; the publication is gone for good and the owner publishes again with a new link.
   Lines: `docs/adr/0029-web-publishing.md:77-82`
