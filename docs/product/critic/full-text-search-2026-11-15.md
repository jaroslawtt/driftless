# Critic: full-text-search — 2026-11-15

Plan: `.scratch/full-text-search/spec.md`
Verdict: Reorder — ticket 03 changes the default order for `q` before ticket 04 teaches the frontend about it, and ticket 02 leaves the write-cost fallback undefined.

## Objections

### 1. Ticket 03 ships a backend default of relevance order while the frontend still draws date groups until ticket 04

Fact: `frontend/src/_pages/documents/libs/helpers/documents-sort.helper.ts:21` returns `sort ?? getDefaultDocumentListSort(tab)` as the order on screen, and CLAUDE.md says the card view groups into "Today / Previous 7 days / Earlier" for `edited-desc`; ticket `full-text-search/03` makes the backend default `relevance-desc` when `q` is set, while `full-text-search/04` (blocked by 03) is the first to change `getDocumentsSort`, the groups and the sort button.

Judgement: Between the merges of 03 and 04, a search shows a relevance-ordered list under date headings and a "Last edited" sort label, which CLAUDE.md itself calls untrue ("a group laid over an order the list does not have"). Either 03 keeps the old default for `q` (new default switched in 04), or the frontend part of the default (`getDocumentsSort`, grouping off) moves into 03.

Owner decision:

### 2. Ticket 02 writes `search_text` on every room write into a stored generated tsvector with a GIN index, and its cost fallback is not implementable as written

Fact: Ticket 02 step 2 makes `search_vector` `generated always as (… to_tsvector('simple', search_text) …) stored` with a GIN index, step 3 writes `searchText` in the same `UPDATE` as `content` in `saveCollaborationState` (`backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts:1293`, a write every 2 s after the last change and at least every 10 s per CLAUDE.md), and step 5 says "if the write is noticeably slower, do not write `search_text` when the text is unchanged" — but the room code at that line has no previous text to compare with.

Judgement: Every room write on a document up to 200 000 characters of text recomputes the tsvector and updates the GIN index, even for a one-character edit; ADR-0017 already budgets room writes at "unchanged". The fallback needs a stated mechanism (for example comparing a stored hash of `search_text`, or a debounced separate indexing write) and its budget should be set before ticket 02, not discovered inside it.

Owner decision:

### 3. The spec reverses ADR-0012's recorded rejections without naming them

Fact: `docs/adr/0012-document-list-filters-sort-search.md:314-316` lists under "Отвергнуто" "Полнотекстовый поиск `tsvector`" (decision 2) and "Поиск по всему тексту (`content`)" (needs a flat-text column and a backfill; "Владелец назвал `excerpt`"), while the spec says only that the new ADR "дополняет" ADR-0012 and ticket 01 lists decisions 2, 3, 5, 6 as supplemented.

Judgement: The reason for both rejections (owner asked for contains on title and excerpt) no longer holds: the owner asked for whole-text search on 2026-11-15. That is a legitimate revisit, but the ADR should say it supersedes those two "Отвергнуто" items and ADR-0012 should get a pointer, otherwise a later reader finds two accepted documents that contradict each other.

Owner decision:

## Alternative

Same engine, two changes: merge the default-order switch into ticket 04 (03 adds `relevance-desc` as opt-in only), and have ticket 02 measure the room write on a 955 KB document first with a hash-of-text guard designed in. As a cheaper alternative worth pricing in ticket 01: keep `pg_trgm` only and add a trigram index on `search_text`; the spec rejects it for index size, but gives no measurement.

## What the critic cannot know

No product analytics: how often users search, or how long documents are in practice, is unknown. PostgreSQL's planner behaviour and write cost for a GIN-indexed generated tsvector on 100 000 rows was not measured here. Prefix highlighting by `ts_headline` with `:*` queries was not run. No `docs/product` roadmap was named in the brief.
