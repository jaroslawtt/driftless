# Critic: offline-first — 2026-11-17

Plan: `.scratch/offline-first/spec.md`
Verdict: Reorder — the ticket order leaves two edges unblocked (04 links to 05's route, 06 extends 04's list), and ticket 01 must settle two premises the draft predates (offline session check, document generation) before 02-07 start.

## Objections

### 1. The offline shell has no way to check that the session is "alive", so snapshots stay readable by anyone after the session expires

Fact: `spec.md:37-38` limits offline work to "a signed-in user with a live `session` cookie"; ticket `offline-first/01` ("Сессия без сети") says the cookie "is not read from JS" and the server checks its expiry on return; `CLAUDE.md` (session paragraph) says the token lives in one httpOnly cookie, and `frontend/src/proxy.ts` is the only place that tests for it (`hasSessionCookie`, server side, unreachable offline); ticket `offline-first/07` says that after an expired cookie "copies and snapshots are kept"; ticket 03 deletes snapshots only on Sign out, eviction, a 404/403 or the switch.

Judgement: Offline, neither the service worker nor the client can tell a live cookie from an expired or deleted one, so the only gate is the `lastUser` record in IndexedDB, which stays until Sign out. After the session expires (or the cookie is cleared) on a shared computer, the next person opens the installed app and reads the previous user's own and shared documents with no sign-in. That is wider than the "residual risk" ticket 01 plans to record (shared computer until the user signs out) and contradicts the epic's own boundary. Ticket 01 needs a real mechanism (for example a non-httpOnly expiry-time marker written next to the cookie, checked by the shell and by the snapshot reader, with snapshots locked or erased after it passes) or an explicit owner decision to accept this exposure.

Owner decision: Принято (решено без владельца 2026-11-17, по его поручению): не-httpOnly отметка срока сессии и время в IndexedDB; после истечения shell пуст, снимки стёрты, неотправленные копии ADR-0014 остаются. Спека, «Решения после критики», п. 1; тикеты 01 и 03.

### 2. The snapshot in ticket 03 carries no document `generation`, and the existing local-copy code applies a record that lacks one

Fact: ticket `offline-first/03` lists the snapshot as "Y.Doc, title, excerpt, owner, access, schemaVersion, dates, last-opened time" and ticket 05 gives the offline provider no connection and so no ticket answer; `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx:373-380` says a local copy with no `generation` "was made before the page knew it … and is applied as before", and only a copy with a different generation is held (ADR-0017, decision 6; `generationRef` at line 574 is filled from the connection's ticket).

Judgement: Restore (ADR-0017) replaces the document with a new Y.Doc and a new generation. An offline edit made on a snapshot of the old generation is written with no generation (the page never had a ticket), so on return it is applied as ordinary and sent into a room rebuilt from JSON. Only the `knownClientIds` guard stands between that and doubled text or a lost session of work, and ticket 05 plans to take those ids "from the snapshot" without saying the snapshot stores them. Ticket 01/03 should add `generation` (and `knownClientIds`) to the snapshot, make the offline writer stamp it on local copies, and ticket 07 should name the 4411 / 409 `generation-changed` path as an acceptance case; today none of the seven tickets mentions generation.

Owner decision: Принято: снимок хранит `generation` и `knownClientIds`, копия правок без сети несёт `generation`; приёмка тикета 07 — «Save as a copy» после restore. Спека, п. 2.

### 3. Ticket 04 links to a route that ticket 05 builds, and ticket 06 extends a list that ticket 04 builds, but neither names the other in `Blocked by:`

Fact: ticket `offline-first/04` has `Blocked by: 02, 03` and says "the link to a document leads to the offline route of ticket 05"; ticket `offline-first/06` has `Blocked by: 02, 05` and says "the list (ticket 04) shows the draft as «Not created yet»"; the spec's ticket list gives no waves table.

Judgement: A wave scheduler reads only `Blocked by:`, so 04 can be implemented and merged before 05 with every card link pointing at a route that does not exist, and 06 can land before 04 with nothing to extend (or two tickets editing the same list component in parallel). The fix is cheap: `04` blocked by `02, 03, 05`, or the link path fixed in ADR-0023 so 04 can ship with a constant; `06` blocked by `04`.

Owner decision: Принято: `04` блокируется `02, 03, 05`, `06` — `04, 05`. Спека, п. 3.

## Alternative

Ship the epic in two stages instead of one. Stage one is tickets 01-03 plus 05 for existing documents (read and edit from a snapshot, no list, no creation, no PWA install), with the session check from objection 1 and the generation stamp from objection 2 built in. Stage two is 04, 06 and 07. This gets the riskiest unknowns (a cold-start client route around server components, the session gate) proven on one screen before the list and the draft queue depend on them. The current plan is still better if the owner wants a single reviewable sequence and accepts that the first useful result (open and edit a document offline) comes only with 05, after 02-03.

## What the critic cannot know

- Whether Next 16's App Router can cold-start a client route from the service worker's cached shell at a different URL (`/documents/<id>` answered with the `/offline` page) with working hydration; no ticket has a spike for it and the critic ran none.
- Images and file attachments (ADR-0022) are fetched from `/api/documents/<id>/attachments/<id>` with `Cache-Control: private, no-cache` and a session check, and the plan caches only static assets, so an offline snapshot would show broken images; ADR-0022 deferred "upload without network" to this epic, and the spec neither takes nor excludes it. Not raised as an objection because the right behaviour (broken image placeholder or stored thumbnails) is a product choice.
- Comments, spaces (the offline list has no `space` place) and notifications also postdate the draft; their offline behaviour is not described and could not be assessed here.
- Whether 200 MiB is a sensible storage budget: no measurement exists and there is no product analytics.
- The profile was found (Full mode); the line numbers in ticket 06 (`document-save-provider.tsx:705-756`) point near the `create` function, which is now at about lines 705-760 of a 1782-line file, so they hold only roughly.
