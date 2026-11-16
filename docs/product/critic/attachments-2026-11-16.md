# Critic: attachments — 2026-11-16

Plan: `.scratch/attachments/spec.md`
Verdict: Reorder — the spike that can invalidate the ADR (04) runs after the ADR is accepted and after the whole backend (02) is built, and two facts the tickets rely on (the schema version hash, the `documentId` in the image URL) are wrong or missing.

## Objections

### 1. Adding the `image` and `file` node types changes `getDocumentSchemaVersion()`, which makes every existing history version and every unsent local copy "incompatible"; no ticket mentions it

Fact: `shared/src/packages/collaboration/libs/helpers/get-document-schema-version/get-document-schema-version.helper.ts:41-52` hashes the sorted `Object.values(DocumentNodeType)`; `backend/src/packages/document-versions/document-version.service.ts:212` returns `compatible: false, reason: "unsupported-schema"` and `:443` throws `incompatible` (restore refused) for any stored version whose `schemaVersion` differs from the current one; `docs/adr/0014-offline-local-copies.md:377` says a local copy with another `schemaVersion` is not applied. Ticket 03 adds `DocumentNodeType.IMAGE` and `FILE` and the spec (lines 191-195) says restore "checks the JSON with the schema" and does not mention the version string at all.

Judgement: On deploy, every stored history version of every document turns into metadata with no content and cannot be restored, every open old client gets 4426, and every unsent local copy goes to "Save as a copy" / "Discard". This is a data-visible regression of two shipped epics (ADR-0017, ADR-0014) caused by a ticket labelled as adding a feature. It needs an explicit decision in the ADR (accept and announce, or make the compatibility check tolerate added node types) and a test in ticket 03; today the acceptance criteria would pass while history is broken.

Owner decision: принято: схема остаётся надмножеством старой, общий код держит список принятых прежних версий; история и локальные копии предыдущей схемы читаются и восстанавливаются, решение в тикете 01, реализация и тесты в тикете 03.

### 2. The image URL is defined two incompatible ways, and the node cannot know the document id it needs

Fact: ticket 03 (slice 4) renders `<img src="/api/attachments/<id>">` and the spec (Развилка 1) names `GET /api/attachments/:id`; ticket 04 (slice 3) defines `GET /api/attachments/<id>?documentId=<uuid>`, and ticket 02 serves the file at `GET /documents/:id/attachments/:attachmentId`, which needs the document id. The node's attributes are only `attachmentId`, `alt` (image) and `name`, `size` (file) (ticket 03, slice 1), and `renderHTML` for the static render receives no document id.

Judgement: As written, ticket 03's output cannot load a single image: either the route handler must look the document up from the attachment id (a new backend route that is in no ticket, and an access check not scoped by document), or the node and the static renderer need the document id passed as an extension option from the page. Both change ticket 02 or 03 and the spike in 04; found late, it costs a rework of the backend routes after 02 is merged.

Owner decision: принято: один адрес `/api/documents/<documentId>/attachments/<attachmentId>`, id документа приходит опцией расширения, а не атрибутом узла; тикеты 01-04 и спека согласованы.

### 3. The spike that can overturn the ADR is scheduled after the ADR and after the whole backend

Fact: ticket 01 slice 2 says the ADR records "the result of the ticket 04 spike as a condition: if Next buffers or cuts the body, the ADR is revisited by the owner"; ticket 04 is `Blocked by: 02`, ticket 02 is `Blocked by: 01`; spec "Развилка 1" names "does Next buffer the body in `proxy.ts`" as the risk ticket 04 checks first. `frontend/src/proxy.ts:25-30` matches every path except static assets, so `/api/attachments` goes through the proxy; the only existing route handler is `frontend/src/app/api/notifications/unread-count/route.ts`, a one-line GET re-export with no body.

Judgement: The riskiest premise of the epic (25 MiB streamed through Next with a session) is checked third, after an ADR is accepted and a full backend (table, migration, storage, limits) is built on it. The spike needs only a throwaway route handler and a stub backend, no ticket 02. Run it first (inside ticket 01 or as a ticket 00), so the ADR is accepted with the measured result instead of "revisit if".

Owner decision: принято: спайк стриминга переезжает в первый срез тикета 01 до ADR; рекомендованный запасной путь — прямой маршрут бэкенда с коротким подписанным токеном; тикет 04 только строит мост.

## Alternative

Keep the seven tickets, but: (a) move the streaming spike ahead of the ADR and put its numbers into ticket 01; (b) decide the `documentId` contract (one URL shape, one place the id comes from) in ticket 01 and carry it into tickets 02, 03 and 04; (c) add to ticket 03 an explicit decision and test for `getDocumentSchemaVersion()` against stored versions and local copies. This is closest to the current plan; the only cheaper alternative, doing nothing about the schema version, is worse because it silently breaks history.

## What the critic cannot know

- Whether Next 16 streams a 25 MiB request body through `proxy.ts` and a route handler without buffering: not run, only the proxy matcher and the existing route were read.
- Whether the owner accepts a one-time loss of history readability at deploy; there is no product analytics to say how many versions exist or how often restore is used.
- The plan's tickets 05-07 were read less closely than 01-04; the e2e ticket 07 was not reviewed.
- Profile found (Full mode, `language.team` en); the spec and tickets are in Russian, the review is in English per the profile.
