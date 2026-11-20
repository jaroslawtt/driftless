# Critic: version-diff — 2026-11-20

Plan: `.scratch/version-diff/spec.md`
Verdict: Keep — the five tickets, their order and their dependencies hold, and the code the spec cites says what the spec says it does; both objections are fixed inside tickets 01, 03 and 04 without changing the order or the cut.

## Objections

### 1. "Show changes in this version" finds the previous version in the loaded history list, but the list is paged, so the previous version may not be loaded yet

Fact: `.scratch/version-diff/spec.md:73-74` (decision 5c) takes "ближайшей более ранней версией, которую участник может читать (по списку истории; у первой доступной — «This is the earliest version you can see», без diff)". The list arrives in pages: `use-document-version-history.hook.ts:199-212` (`loadMore`) asks for the next page only when the user presses "Load older versions" and `timeline.nextCursor` is not null, and `document-version-preview.tsx:149` builds the choices from the `items` loaded so far. `CLAUDE.md:29-31` says `GET /documents/:id/versions` returns 20 items by default, and that `before` is "a positive, safe-integer decimal sequence, used as an exclusive upper bound"; `documentVersionsListAction` (`frontend/src/packages/document-versions/libs/actions/document-versions-list.action.ts:18-24`) already accepts `before`.

Judgement: If the list is the source, the 20th loaded version (the oldest one loaded) has no earlier item in memory. It would be wrongly labelled "the earliest version you can see", or it would compare with nothing, until the user loads another page. The same gap affects "Compare with", which offers only the loaded versions. The fix costs one request and no new route: ask `before=<historySequence>` and take the first item. Ticket 04 should say this, and its tests should cover the last item of a page.

Owner decision: accepted into the spec 2026-11-20 (decision 5 and ticket 04: the previous version is asked with `before=`), decided without the owner.

### 2. The non-colour cues for changes (underline for inserted, strikethrough for deleted) are the same as two marks a document can already hold

Fact: `.scratch/version-diff/spec.md:56-57` and `:61-62` (decision 3) draw inserted text as "`<ins>` (зелёный фон и подчёркивание)" and deleted text as "`<del>` … (красный фон, зачёркивание)", and call this "Не только цвет: подчёркивание и зачёркивание". `shared/src/packages/documents/libs/enums/document-mark-type.enum.ts:6-7` lists `STRIKE: "strike"` and `UNDERLINE: "underline"` among the document's own marks. In forced colours, `frontend/src/app/globals.css:458-462` already paints every `mark` (a user's highlight) with `Mark` / `MarkText`, the same pair the spec gives to the diff.

Judgement: A reader who cannot tell green from red cannot tell an inserted word from one the author underlined, or a deleted word from one the author struck through. The spec's own acceptance line, "изменения различимы без цвета" (`:148`), then fails on any document that uses those marks. In forced colours only the frame the spec mentions keeps a diff apart from a highlight, so that frame is required, not optional. Ticket 01 or 03 should pick a cue no document mark uses, such as a visible "+" / "−" marker before the change or a wavy or double line, and test it on text that is underlined, struck through and highlighted.

Owner decision: accepted into the spec 2026-11-20 (decision 3: "+" / "−" markers, double lines, a required frame in forced colours, tests on marked text), decided without the owner.

## Alternative

The closest other plan drops the single annotated document and keeps "Side by side", adding only a highlight of the changed blocks on both sides (block-level comparison, no word level and no deleted content inserted into the newer side). That plan avoids the hardest part of ticket 03, drawing deleted content inside the newer version's structure, and needs no word-level work limit. The spec's plan is still better. A one-word edit in a long paragraph is the case the epic exists for (`spec.md:7-9`), and a block highlight would not find it. The work limit of decision 6 already bounds the cost of the word level.

## What the critic cannot know

- No ticket files exist yet (`.scratch/version-diff/issues/` is absent), so no `Blocked by:` lines could be checked; the order was read from the spec's table (`spec.md:133-141`).
- How fast the diff runs on a 955 KB document, and whether it needs a Web Worker, is unknown until ticket 01 measures it. Whether Next 16's production build bundles a Web Worker that imports `shared` source through `@shared/*` was not checked.
- There is no product analytics, so how often owners compare versions, and how long their documents are, is not known.
