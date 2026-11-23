# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# Driftless

> **Product:** _TODO — describe what Driftless is and does in 1–3 sentences._
> _(Replace this line so AI sessions always start with accurate product context.)_

## Overview

Document version history storage and API implement the first backend part of
[ADR-0017](docs/adr/0017-document-version-history.md), the accepted history and
restoration decision. New documents receive an atomic baseline; existing documents
receive one on their first history list or named checkpoint request. Ordinary
room writes create automatic history points on the cadence below. The history
panel (ticket version-history/05, below) reads and checkpoints, and the
owner restores from it with a confirmation (ticket version-history/06, below),
which also carries the frontend side of the generation-aware protocol. The
restore operation (ADR-0017, decisions 4–6; ticket version-history/04) exists
on the server but is **disabled** until the strict mode below is switched on:
the list reports `restoreEnabled` from `HISTORY_RESTORE_ENABLED`, which is
off by default.

Document comments (comments on selected text, replies, resolve, a panel; the storage, the HTTP API, the live notice, the panel and the anchors in the text exist, "Comments storage and API", "Real-time editing", "Comments panel" and "Comment anchors in the text" below) are decided in [ADR-0019](docs/adr/0019-document-comments.md): separate tables, Yjs relative-position anchors, a server-to-client `COMMENTS = 5` room notice, viewers may comment.

History routes are mounted under `/documents/:id/versions`:

- `GET /` returns metadata only, newest `historySequence` first. `pageSize`
  defaults to 20 and is at most 50. The optional `before` cursor is a positive,
  safe-integer decimal sequence, used as an exclusive upper bound. `nextCursor`
  is null at the end. Concurrent newer inserts do not shift subsequent pages.
- `GET /:versionId` returns `{ version, compatible: true, content }` for a
  validated compatible snapshot. An unsupported schema returns metadata with
  `compatible: false, reason: "unsupported-schema"` and no content. A corrupt
  compatible snapshot returns 422. A version cannot be read through another
  document's id.
- `POST /` accepts only `{ name }` and returns the created detail with 201.
  The name is trimmed, contains 1–120 Unicode code points, and excludes control
  characters and malformed UTF-16. Owners and editors can create checkpoints
  on active documents. Intentional named checkpoints remain separate.
- `DELETE /:versionId` requires `{ confirm: true }`. Only the current owner
  can delete named or before-restore versions on an active document. A version
  held by an unexpired internal restore reservation returns 409. Deletion frees
  its quota and leaves the current document unchanged.

Every history request checks current document access. A member reads only
sequences at or above the current membership's `historyFloor`. A new or rejoined
membership atomically receives `lastHistorySequence + 1` under the parent document
lock. Role changes and link upgrades preserve the floor; pre-migration memberships
start at zero. Capture requests authorize before waiting for the room, then recheck
access, membership incarnation, and generation under database locks. Inaccessible
documents, earlier history, and all history in Trash return 404. Only owners read
archived history; writes require unarchiving. Document purge cascades versions
and reservations.

Web publishing storage and API (ADR-0029, decisions 1-3, 9, 15 and 16; ticket
web-publishing/02; `backend/src/packages/document-publications/`,
`shared/src/packages/document-publications/`; migration `0024`). The backend
side of the owner (the guest routes, page and the owner's interface are the
paragraphs below). The switch `WEB_PUBLISHING_ENABLED`
(`config.webPublishing.enabled`, Zod, **on by default since ticket 05**: not
set or empty is on, only `"false"` turns it off, `backend/.env.example`) gates every route of the epic: off, `GET`, `PUT`, `DELETE
/documents/:id/publication` and `GET /account/publications` answer 404 **before
the session is read** (as the Google routes); the preload `bun-test.setup.ts`
pins it to `"true"` whatever `backend/.env` says, and the test of the off case
builds its own controllers. Table `document_publications` (`document_id` primary
key with `ON DELETE CASCADE` from `documents`, so purge, the Trash purger and an
account deletion remove it; `token` unique, `Token.generate()`, 43 base64url
characters, stored as is; `title`; `content` jsonb, the snapshot; `content_hash`,
SHA-256 of the canonical JSON; `published_at`, `updated_at`). The canonical JSON
and its hash are one helper, `canonicalJson` / `hashCanonicalJson`
(`backend/src/libs/helpers/canonical-json/`), shared with the history snapshots.
Owner routes under `/documents/:id/publication`, behind `sessionPlugin`: `GET` →
`{ publication: { token, publishedAt, updatedAt, isCurrent } | null }`
(`isCurrent`: the stored hash equals the hash of the document now, as an open
room holds it, else as stored); `PUT` (body empty or `{}`, at most 1 KiB: 413,
else 422) creates the publication with a new token (201) or replaces the
snapshot and keeps the token (200); `DELETE` → 204 also with no publication (a new
`PUT` then makes a new token). The snapshot is `DocumentService.findLive` (changes
a room accepted and has not written yet) or the stored content, validated and
sanitized, the title `getDocumentTitle`; the `documents` row (`version`,
`updated_at`), the history and `historySequence` do not change. Refusals follow
ADR-0008: a malformed, missing or foreign id one 404, a member (editor or
viewer) 403, a document in Trash 404 (archive is no obstacle); the order is the
switch (404), 401, 413/422, 404, 403, Trash 404, 429 (30 `PUT` and `DELETE` a
minute per user, `RateLimiter`, `Retry-After` 2). **Race with Trash**: `PUT` reads
the document `FOR KEY SHARE` in the transaction that writes the publication (the
room's ordinary write is not blocked), the move to Trash holds `FOR UPDATE`, so
either the publish commits first and Trash then deletes the publication, or Trash
commits first and the publish is 404; no publication of a document in Trash can
stay. `DocumentService.trash` deletes the publications of the moved documents in
the same transaction as `updateLifecycle` and `POST /documents/trash` answers
200 `{ unpublishedIds }` (`documentTrashResponseValidationSchema`, the ids that
had one, in request order; a repeat `[]`; works with the switch off); archive,
unarchive, restore and purge stay 204, and restore does not bring a publication
back. `GET /account/publications` → `{ items: [{ documentId, title, token,
publishedAt, updatedAt }] }`, the caller's own documents (archived too), most
recently refreshed first. The attachment sweeper's pass 1 counts the snapshot as a
reference. The service writes no log line, so no token reaches a log. On the
frontend `requestDocumentLifecycle` reads the Trash answer with that schema and
`documentsTrashAction` answers `{ status: "success", unpublishedIds }` (a body it
cannot read is `[]`: the move succeeded); the toasts are "Web publishing, the
owner's interface" below.

Web publishing, the guest routes (ADR-0029, decisions 4-8, 10 and 15; ticket
web-publishing/03; `published-document.controller.ts`,
`published-document.service.ts` in `backend/src/packages/document-publications/`,
`PublishedApiPath` and `publishedDocumentValidationSchema` in shared; no
migration). The first backend routes with no `sessionPlugin`, mounted under
`ApiPath.PUBLISHED` (`/published`): `GET /published/:token` answers 200
`{ title, content, publishedAt, updatedAt }` (`z.strictObject`; the content is
the snapshot, no document id, owner, token or comment) and `GET
/published/:token/attachments/:attachmentId` the bytes of a picture. **One
404**: every "no" answers `{ message: "Page not found" }` with the same
headers (the switch off, a token that is not 43 base64url characters, an
unknown token, a withdrawn publication, a document in Trash, a purged one, a
deleted account, a malformed attachment id, an attachment of another document
or another page, one the snapshot does not name, one that is not a picture of
`ATTACHMENT_IMAGE_TYPES` (a text file, an SVG), a file gone from the disk).
Order: the switch (404), the token's shape (404, no query to the database;
the attachment id's shape too), the client-address bucket (`getClientAddress`
of `X-Driftless-Client-Address`; 60 pages and 300 pictures a minute, separate
`RateLimiter`s: 429 `{ message }` with `Retry-After`, the only bucket that
refuses), the token bucket (600 a minute) and the process one (3000, a
`ProcessRateLimiter`) that only write one fixed `console.warn` a window, no
token in it, and let the request go on, so a script that forges addresses
cannot switch a published page off, then the lookup
(`findLiveByToken`: the publication joined to a document with `trashed_at is
null`, a second guard beside Trash's own delete). A picture is served only when
`getDocumentAttachmentIds(snapshot)` names it, the row belongs to the
publication's document, `kind` is `image` and its type, found by the bytes at
upload, is in the list. `If-None-Match` is a 304 only after all of that
(`ETag` the quoted SHA-256), so a withdrawn page never answers 304. Headers:
the page `Cache-Control: no-store`; a picture `private, no-cache`, `ETag`,
`X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src
'none'; sandbox; frame-ancestors 'none'` (the last since ticket
debt-cleanup/05, ADR-0029 «Уточнение 2026-11-23»), `Content-Disposition: inline; filename*=UTF-8''…`; both,
errors included, `X-Robots-Tag: noindex, nofollow, noarchive` and
`Referrer-Policy: no-referrer`; never `public` or `max-age`. The guest code
imports no comments, history, rooms, sessions or avatars (a test reads its
imports) and logs nothing but the two fixed warnings. The Next bridge and
the page are "Web publishing, the guest page" below (ticket 04), the owner's
interface is "Web publishing, the owner's interface" below (ticket 05).
Tests: `published.test.ts`.

Web publishing, the guest page (ADR-0029, decisions 4, 5, 10 and 14; ticket
web-publishing/04; `frontend/src/_pages/published-page/`,
`frontend/src/packages/document-publications/`, `app/p/[token]/`,
`app/api/published/[token]/attachments/[attachmentId]/route.ts`; no backend
change). `/p/<token>` (`AppRoute.PUBLISHED`, **not** in `APP_ROUTE_ACCESS`:
open to a guest and a signed-in user alike, the proxy passes both) is a
**server component**: `getPublishedPage(token)` (`cache()` per render) checks
the token's shape (43 base64url characters, `isPublishedToken`; the wrong one
is `notFound()` with no request), asks `GET /published/:token` through
`requestApi`, never `requestApiWithSession` (no `Authorization`, no cookie;
only `X-Driftless-Client-Address`, the first `X-Forwarded-For` address, goes
along), and checks the answer with `publishedDocumentValidationSchema`. The
backend's 404 is `notFound()`: "This page isn't available" / "The link may be
wrong, or the page is no longer published." with status 404 (the one answer
for every "no"); its 429 is the message "Too many requests. Try again in a
minute." with **status 200** (a page cannot set 429); any other failure goes
to `app/error.tsx`. The page is `StaticDocumentContent` in a 720px column
(the print page's) with `getDocumentExtensions("", { attachmentSource })`, then
"Published <date>" and, when `updatedAt` differs, "Updated <date>" (UTC,
`getDateLabel`); no sidebar, user menu, bell, "Open in editor" or "Published
by", and the HTML holds no document id, owner, email, `/documents/` or
`/api/documents/`. The theme is the device's (ADR-0028), print is light.
**`attachmentSource` replaces the `documentId` option** of
`getDocumentExtensions`, `DocumentImage` and `DocumentFile`: a union
`{ kind: "document", documentId } | { kind: "publication", token }`
(`AttachmentSource`), turned into an address by `getAttachmentUrl(source,
attachmentId)` through an exhaustive `switch` with a `never` default
(`/api/documents/<id>/attachments/<id>` or
`/api/published/<token>/attachments/<id>`); a node's storage
(`setAttachmentDocumentId`) still wins over the option
(`resolveAttachmentSource`). On a published page a file card is the name and
size, no link, and "Download isn't available on the published page"; a
missing source or a picture that fails stays "File unavailable". **The
extensions now import their values from `@tiptap/core`**, a direct dependency
pinned to 3.31.3 like the other Tiptap packages (one copy in the lock), not
from `@tiptap/react`, which is a `"use client"` module whose values are client
references on the server (`Extension.create is not a function` at build);
`@tiptap/react` stays for types, the editor and the node views. **The picture
bridge** `GET /api/published/<token>/attachments/<attachmentId>`
(`getPublishedAttachmentResponse`, on `file-bridge`, whose `getFileResponse`
takes `anonymousHeaders` for a route with no session: `requestApiStream`, no
cookie read, no `Authorization`): the token's shape and the id as a UUID are
checked first (the same 404 `{ message: "Page not found" }`, no backend
request), only `If-None-Match` and the client's address go to the backend, only
`Content-Type`, `Content-Length`, `Content-Disposition`, `ETag`,
`Cache-Control`, `X-Content-Type-Options`, `Content-Security-Policy` and
`X-Robots-Tag` come back, a 404 and a 429 (with `Retry-After`) pass as they
are, anything else is a 502 with a fixed text, a client that leaves aborts the
backend request, and the handler logs nothing, so the token reaches no log of
Next. **Headers** (`next.config.ts`): `/p/:path*` gets `Referrer-Policy:
no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy:
frame-ancestors 'none'`, `X-Robots-Tag: noindex, nofollow, noarchive` and
`Cache-Control: no-store`; `/api/published/:path*` the first three without the
CSP, which would replace the backend's `default-src 'none'; sandbox;
frame-ancestors 'none'` (the backend's CSP, since ticket debt-cleanup/05,
keeps a picture out of a frame beside `X-Frame-Options`), and keeps the backend's
`Cache-Control: private, no-cache`. `metadata`: `title` is the snapshot's,
`robots: { index: false, follow: false }`, no description, no Open Graph.
`robots.txt` does not close `/p/` (a crawler must read the `noindex`). The
service worker ignores `/p` and `/p/*` (`IGNORED_PATH_PREFIXES`) and
`ServiceWorkerRegistration` does not register there (a guest never opened the
app); `proxy.ts`'s matcher is unchanged. `/offline-shell` stays `○`. Tests:
`published-page.test.tsx`, `get-published-page.test.ts`,
`published-attachment-bridge.test.ts` (a real `node:http` backend),
`next.config.test.ts`, `get-request-route.test.ts`,
`service-worker-registration.test.tsx`, `proxy.test.ts`,
`app-route.enum.test.ts` and the publication cases of
`document-attachment-nodes.extension.test.tsx`.

Web publishing, the owner's interface (ADR-0029, decisions 2, 3, 9, 15 and 16;
ticket web-publishing/05; `frontend/src/packages/document-publications/`,
`share-dialog/publish-to-web-section.tsx`,
`_pages/settings/libs/components/published-pages-section/`; no migration).
**The switch is on by default now**: `WEB_PUBLISHING_ENABLED` unset or empty is
on, `"false"` is off (the config test holds the three values; the off case of the
backend tests builds its own controllers, and the preload still pins `"true"`).
Server actions (`documentPublicationGetAction`, `…PublishAction` (`PUT`),
`…UnpublishAction` (`DELETE`), `accountPublicationsListAction`) go through
`requestDocumentPublications`: the document id checked as a UUID, the answer with
the shared schemas, a 401 to `/session-expired?next=` (the document's page, or
`/settings`), 403, 404, 413/422 and 429 to reasons (`forbidden`, `not-found`,
`invalid`, `rate-limited`), a call that never reached the backend `unreachable`.
**A 404 of the owner's `GET` means "publishing is off"**: the Share dialog and
`/settings` draw no section. The Share dialog's owner view (`ShareDialogRoot`)
reads the publication beside the sharing on every opening; any failed read also
leaves the section out (a switch that cannot say whether the page is published
would lie). "Publish to web" sits under the link section: a switch whose
turning on asks in an `AlertDialog` ("Anyone with the link can read this page
without signing in. It shows the document as it is now, with its pictures;
comments, history and names are not shown." → "Publish"), the absolute link
(`window.location.origin` + `/p/<token>`, `getPublishedPagePath`: the token only)
with "Copy link", "Published version from <UTC time>" (`formatUtcDateTime`, the
answer's `updatedAt`), and, while `isCurrent` is false, "The document has changed
since it was published" with "Update published version" (the same `PUT`); turning
off asks ("The link will stop working for good. Publishing again makes a new
link." → "Unpublish"). It shares the dialog's one-change-at-a-time `run`: while
a change is out the switch, "Update", "Copy link" and "Unpublish" are
`aria-disabled`, the notice says "Saving…", the dialog shows only the server's
answer and a refusal is the dialog's `role="alert"`. Editors and readers have no
Share button, so no section. **Trash toasts** (`getTrashMessage`, in the
editor's menu and in `DocumentActionsProvider`): from `unpublishedIds` one
document says "Moved to Trash and unpublished", a set "N documents moved to
Trash, M unpublished", none unpublished the older texts; Undo restores the
document, never the publication. **`/settings`** has "Published pages"
(`PublishedPagesSection`, after Sessions, drawn only when
`accountPublicationsListAction` did not answer 404): each page's title,
"Published <UTC date>", "Copy link" and "Unpublish" behind the same confirmation;
empty "You haven't published anything"; one request at a time, the list after a
change is the server's answer read again, a failed read is "Couldn't load your
published pages." with "Try again". No view of the owner's email or name reaches
a guest. Tests: `share-dialog.test.tsx`, `published-pages-section.test.tsx`,
`document-publications-actions.test.ts`, the Trash cases of
`document-editor.test.tsx` and `documents.test.tsx`,
`get-trash-message.helper.test.ts`, `config.test.ts`.

Verification of web-publishing (ticket web-publishing/06; ADR-0029).
`web-publishing-process.test.ts` (in `backend/src/packages/document-publications/`)
starts a separate backend process on `driftless_test` (an `ATTACHMENTS_DIR` of
its own, `WEB_PUBLISHING_ENABLED=true`, stdout and stderr captured; no Mailpit)
under advisory locks 5005004, 5005003 and 5005002, in that order, let go when it
first answers, and drives it with HTTP and y-websocket clients; guest calls carry
no cookie and no `Authorization`, each with an address of its own in
`X-Driftless-Client-Address`. It covers: the owner publishing (201), a guest and a
signed-in stranger reading the same page and the picture (headers `no-store`,
`X-Robots-Tag`, `no-referrer`; picture `private, no-cache`, `ETag`, `nosniff`,
sandbox, 304), an editor and a viewer refused with 403 on every owner route; a
picture of another page, one the snapshot does not name and a text file all the
one 404; a change in an open room making `isCurrent` false and Update keeping the
token; Unpublish, and a new token after publishing again; Trash answering 200
`{ unpublishedIds }` (a repeat `[]`), Restore bringing no page back, archive
keeping it; a publication row put in by hand for a document in Trash still 404
(the second guard `trashed_at is null` of `findLiveByToken`); purge and an
account deletion removing the page and the row; the same 404 body and headers for
a malformed token, an unknown one and a foreign attachment; the 61st page from one
address 429 with `Retry-After` (message "Too many attempts. Try again later.");
and 798 requests for one token from 14 addresses, all 200, with exactly one
token-bucket warning in the output (the bucket refills 10 a second, so the
requests are sent in parallel batches). At the end every guest answer and the
whole process output are checked: no document id, owner id, email or name, no
comment text, and no token in the output. Not measured: the timing difference
between a live and an unknown token. `pnpm e2e:web-publishing` (Playwright,
`e2e/web-publishing/`, not part of `pnpm test`, the gate or CI; ports 3100/3101
as `e2e:history` (`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`), `next dev` with
`NEXT_PUBLIC_SERVICE_WORKER=1` after `sw:generate`, an `ATTACHMENTS_DIR` made for
the run, users `e2e-web-publishing-<tag>-`, deleted with the directory at the end
by `backend/src/scripts/e2e-web-publishing-database.ts`, which prints "Throwaway
users deleted"; screenshots in `e2e/web-publishing/results/`) has an owner who
writes a document with a picture and a file, opens Share, "Publish to web", reads
the `AlertDialog` and publishes; a guest in a clean context reads `/p/<token>`
(title, text, the picture loaded, the file card with no link, `X-Robots-Tag`,
`no-referrer`, `X-Frame-Options: DENY`, HTML without the document id, owner id,
email or name, no service-worker registration); a second signed-in user sees the
same page; the owner edits and the dialog offers "Update published version", after
which the guest reloads into the change; while that update's server action is
held by the test (`page.route` on the document's own URL, the `Next-Action`
header) the dialog's notice reads "Saving…" and the "Publish to web" switch and
"Copy public link" are `aria-disabled`, then the server's answer shows; the
guest's reload of a page with a picture gets a 304 from the bridge
(`/api/published/<token>/attachments/<id>`, a `response` listener); a burst of
100 requests for `/p/<token>` with one `X-Forwarded-For` address of the
documentation range (`203.0.113.x`, one per run) makes the next guest from that
address read "Too many requests. Try again in a minute." with status 200;
`/settings`' "Published pages" lists it
and "Unpublish" (confirmed) makes the guest's page "This page isn't available";
publishing again gives a new token, and Move to Trash says "Moved to Trash and
unpublished", and Restore leaves the link 404. Under `next dev` Next rewrites the
page's `Cache-Control` to `no-cache, must-revalidate`, so the browser run checks
"no-store or no-cache" and the configured `no-store` is seen only in a production
build.

E2E backend start (ticket debt-cleanup/03; `backend/src/scripts/e2e-backend.ts`).
A starting backend runs the retention purges and the attachment sweeper at once
over every row of the shared `driftless_test`, and the tests of those cleaners
seed such rows under session-level advisory locks. The `webServer` command of
all 12 `e2e/*/playwright.config.ts` is therefore `bun run
src/scripts/e2e-backend.ts`, not `bun run src/index.ts`: on a connection of its
own to `DATABASE_URL` (which must end in `_test`) it takes `pg_advisory_lock`
5005004, 5005003 and 5005002 in that order (the process tests' order), starts
`bun run src/index.ts` with its own environment, polls `/auth/me` on `PORT` (a
401 is an answer), lets the locks go after the first answer, passes `SIGTERM`
and `SIGINT` to the backend and exits with its code. The backend's `timeout` in
the configs is 150 s, since the wait for the locks counts in it.

Snapshots are independently stored normalized JSON, bounded by the existing
1 MiB UTF-8 content limit. SHA-256 hashes canonical JSON with object keys sorted
by UTF-16 code units, array order preserved, and standard JSON scalar encoding.
The stored schema version, hash, bytes, content, and source generation belong
to the same captured state. Checkpoint creation changes only the history sequence,
never current title, content, write counter, or edited time. Named history is
limited to 50 checkpoints; named and before-restore JSON together have a 100 MiB
budget. Exhaustion returns 409 before inserting anything and explains owner cleanup.
The separate 50 before-restore limit is declared for the future restore writer.

The room registry serializes capture requests through their history transaction.
It waits for opening outside database locks, then supplies a synchronous detached
content read under the parent row lock. This includes accepted unflushed updates
and the last content of a closing room. Later accepted updates belong to a later
checkpoint. A failed final flush retains the room and its state; a subsequent room
open retries retained saves before reading the database. A failure specific to one
document blocks reopening that document, while unrelated documents can open.
Owner purge clears retained state. This is process-memory recovery, not a promise
that ordinary collaboration acknowledgements survive a backend crash.

Automatic points (ADR-0017, decision 3; ticket version-history/03) come from
the room registry's `HistoryScheduler`
(`collaboration/libs/packages/history-scheduler/`), in memory, one entry per
document with pending work, unref'd timers (`COLLABORATION_HISTORY_TIMING`):
a point 30 s after the last accepted change, or 5 min after the first change
not yet covered by a point, whichever is first; a failed capture retries every
30 s, 5 times at most, then the work is dropped until the next change. Before a
capture the registry flushes the room (and fails the capture if the flush
fails), so a point holds only content that is in the row;
`DocumentVersionService.captureAutomatic` then, in one transaction under the
document row lock, reads the persisted content, skips it when its hash equals
the newest point's (opening a room or a repeated flush adds nothing), else
inserts an `automatic` point and prunes. Closing a room after its final write
records pending changes at once; opening a room schedules a check
(`reason: "opened"`, cheap: only when the row is newer than the newest point),
so changes persisted before a crash get a point. A document saved before
history gets its baseline inside the room's first write
(`saveCollaborationState({ ensureBaseline })`), from the content that write
replaces, in the same transaction; later writes of that room do not repeat it.
Retention (`DocumentVersionLimit.AUTOMATIC_*`): baseline and automatic points
keep the newest 100, none older than 30 days, 50 MiB of JSON in total, older
first; named, before-restore and points held by an unexpired reservation are
never removed, and nothing runs for a document nobody changes or opens.
Cost, measured by `pnpm --filter @driftless/backend bench:document-history`
(ticket result): a steady-state room write is unchanged; a point costs about
5 ms on a 3 KB document and 70 ms on a 955 KB one.

Restore (ADR-0017, decision 5; `DocumentVersionService.prepareRestore` /
`restore`, `POST /documents/:id/versions/restore-preparation` and `POST
/documents/:id/versions/:versionId/restore`, owner only). Preparation, in the
registry's per-document queue (the one captures use): the room is flushed,
and the owner gets the current content with an opaque token that lives in
process memory only (5 min, `RestoreTokenStore`, gone after a restart) bound
to the document, owner, `generation`, room instance, the room's count of
accepted content changes (deletions included) and the row's `version`. The
confirmation carries `{ token, operationId }` and the version id in the path.
Order: current rights (owner, active, not Trash: 403/404/409), the stored
result of `operationId` (table `document_version_restore_operations`, kept 7
days; same id and payload returns it, same id with another payload is 409
`operation-conflict`), then the token against the live room, then in one
transaction under the document row lock: owner, generation and row version
rechecked, the selected version locked, schema version and hash checked,
budgets checked (`before-restore` 50, 100 MiB protected), an immutable
`before-restore` version of the stored current state, a new Y.Doc built from
the version's validated JSON through the state check of `POST /documents`, a
new `generation`, content/title/excerpt/`updated_at`, `version + 1` and the
stored result. A version whose canonical hash equals the current one is
`already-current`: no generation change, no safeguard. A stale token, a newer
accepted change, another generation or room instance is 409 `restore-stale`
(codes in `DocumentVersionRestoreErrorCode`; the client looks at the document
again, nothing repeats by itself). While the transaction runs the registry
holds the room (`IRestoreCoordinator`): its messages wait unacknowledged
within `maxPendingBytes` (past it the connection closes with 4413), joins are
closed with 1012. If the transaction replaced the document the old room is
detached (timers cancelled, writes and acks forbidden) and its connections
get 4411 `GENERATION_CHANGED`; if it failed, the row's generation says
whether it committed (unchanged: the room goes on and the held messages are
applied; changed or unreadable: the room closes, retryable). Every room write
(retry, first fill, close flush, baseline) is conditional on the room's
generation; zero rows is `stale` and the room closes without saving again.
The connection ticket carries `generation` and `protocolVersion`
(`COLLABORATION_PROTOCOL_VERSION` 2); the request may name
`expectedGeneration` (409 `generation-changed` when the page's Y.Doc is of
another one) and the upgrade rechecks the generation (4411). Strict mode
(`HISTORY_RESTORE_ENABLED=true`) is the only switch: it enables restore and
refuses a client without `protocolVersion` (426 at the ticket, 4427 at the
upgrade); off, the transitional protocol is admitted and restore answers 409
`restore-disabled`, so one process never has restore and the old protocol
together. Undo and the local-copy path across a restore are the frontend's
(ticket 06, "Restore in the editor" below: the page compares generations
before sending any Y.Doc and starts over on the new one). Residual limits: one process; GET
`/documents/:id` does not yet carry `generation` (the ticket does); archive,
purge and access changes serialize through the document row lock and the
transaction's rechecks, not through the registry queue; acknowledgements stay
acceptance, not durability (a crash before the preparation's flush loses
unwritten changes as before); a restore waits for a room whose final write is
failing (it is refused until that write succeeds).

Version history panel (ADR-0017; ticket version-history/05;
`frontend/src/_pages/document-editor/libs/components/document-version-history/`,
`document-version-preview/`, `frontend/src/packages/document-versions/`). The
editor's top bar has a "Version history" button (`DocumentVersionHistory`, after
Share) for a stored document: not on a draft, and not once the connection ended
for good (`signed-out`, `session-changed`, `access-revoked`, `deleted`,
`trashed`, `generation-changed`), which unmounts the panel and drops what it loaded
(except while this page's own restore is being confirmed: its 4411 may come
before the answer, and the panel stays until the answer reloads the page). It opens a
shadcn `Sheet` with the newest-first timeline (`useDocumentVersionHistory`;
pages of the server's default size by `nextCursor`, "Load older versions"):
name (a checkpoint's own, else "Starting version" / "Automatic version" /
"Before restore"), date, author and a "Kept" mark on protected versions;
loading, empty, error with "Try again", and a page that fails keeps what is
loaded. Metadata carries only `checkpointCreatorId`, so the author is "You",
for the owner the member's email from `GET /documents/:id/sharing`, else
"Another collaborator" ("Former collaborator" when the creator is gone);
automatic and starting points are "Automatic". A viewer reads only; an owner or
editor of an active document may "Name this version" (name checked with
`documentVersionCreateValidationSchema`, the version is added only from the
backend's answer, a refusal such as the protected limit stays in the dialog);
the owner alone may delete a named or before-restore version of an active
document, after an `AlertDialog` that says it is lost for good and the
document stays as it is, then "N of protected history freed". Cancel and a
refusal change nothing. Choosing a version loads it (`GET …/:versionId`) and
`StaticDocumentContent` draws it with its own `getDocumentExtensions`
(read-only, no placeholders): no editor, Y.Doc or UndoManager is made for it,
so the live document and its Undo are never touched. "Compare with" puts a
second version beside it ("Version A" / "Version B", names and dates, no
diff). `compatible: false` shows metadata and an explanation, no content. A
404 or 403 from any history call drops everything loaded and shows "You no
longer have access"; answers that come back after the panel closed, the
selection changed or the document changed are dropped (an epoch and a token
per preview). The server actions (`documentVersionsListAction`, `…GetAction`,
`…CreateAction`, `…DeleteAction`, `…RestorePrepareAction`, `…RestoreAction`) go
through `requestDocumentVersions`, which maps 403, 404, 413/422, the three 409
messages (limit, reserved, archived) and, for the restore routes, the
backend's `code` (`DocumentVersionRestoreErrorCode`: `stale`, `disabled`,
`inactive`, `incompatible`, `limit`, `operation-conflict`) to reasons; a call
that never reached the backend is `unreachable`, whose outcome is unknown.
`requestApi` now carries the answer's `code` next to its `message` when it has
one.

Restore in the editor (ADR-0017, decisions 4–6; ticket version-history/06;
`document-version-restore-dialog/`). The list's `restoreEnabled` is read: the
preview of a version the editor can show has "Restore this version" only for
the owner of an active document, while the server's strict mode is on and the
page is live (no final status). It opens an `AlertDialog` that first waits for
this tab's changes to be acknowledged (`waitForSavedChanges`, which answers
`saved`, `final` or `timeout`: the replacement closes the room, so a change
still on its way would be lost; on `timeout` "Your latest changes aren't saved
yet" with "Check again", on `final`, the page having ended, nothing is
prepared and the dialog closes), then prepares
(`POST …/restore-preparation`: token, current content, whose heading names the
document). It names the version (name or kind, date) and the document, and
warns that the current text is kept first as "Before restore", that everyone
with the document open is disconnected, and that their unsent changes stay in
their browsers as a copy to save or discard, and that Undo of open pages ends.
Confirming sends `{ token, operationId }`: the operation id is made with each
preparation (a new decision), kept for a retry of the same confirmation after
an unknown outcome ("Try again" sends the same pair, so the document is
replaced at most once), and replaced by a fresh preparation after
`restore-stale` or `operation-conflict` ("Check again": the replacement is never
blindly repeated). While a call is out the action is `aria-disabled` and the
dialog does not close (Escape and Cancel are ignored). Success is shown only
after the server's result: `restored` loads the page again
(`reloadWithoutPrompt`, a new Y.Doc, editor and Undo on the new generation),
`already-current` says nothing changed. `disabled` hides the button,
`incompatible`, `inactive`, `limit` and `forbidden` are explained with Close
only, `not-found` closes the preview and reads the list again (a document that
is gone then drops the panel; a 403 drops it at once). Answers that return
after the dialog, the panel or the document went away are dropped (the
dialog's attempt counter and the hook's epoch), so a late result reloads
nothing.

Verification of history and restore (ticket version-history/07). Backend tests
run with `HISTORY_RESTORE_ENABLED` pinned to `false` by the preload
(`bun-test.setup.ts`), whatever `backend/.env` says; a test that needs strict
mode builds its own service, or its own process. `collaboration-history-process.test.ts`
starts a separate backend process in strict mode on `driftless_test` and drives it
with HTTP and y-websocket clients (a TCP relay cuts the connection or holds
bytes): two participants, named versions, restore, 4411, `before-restore`, a
restart that drops restore tokens, operation retry, late messages, the role
matrix, revocation, archive, Trash, purge, an unsupported schema, and an automatic
point on the real 30 s timer. `pnpm e2e:history` (Playwright, `e2e/history/`,
not part of `pnpm test`, the gate or CI) runs the browser scenario with an owner
and an editor on its own ports (3100 frontend with `next dev`, 3101 backend in
strict mode; `E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`), migrates `driftless_test`
first and deletes only its own throwaway users (`backend/src/scripts/e2e-history-database.ts`);
the screenshots go to `e2e/history/results/` (git-ignored).
`pnpm e2e:full-text-search` (ticket full-text-search/05, `e2e/full-text-search/`,
the same ports, not part of `pnpm test`, the gate or CI) has an owner and a
viewer search a word deep in a document in the sidebar, read the highlighted
snippet, switch the table and the "Relevance" / "Last edited" orders, and see
the viewer lose the word after Trash and after revocation; its users carry
the email prefix `e2e-full-text-search-<tag>-` and are deleted at the end
(`backend/src/scripts/e2e-full-text-search-database.ts`).
`collaboration-search-process.test.ts` does the same on a separate backend
process over HTTP and websocket: two clients, the room's write and closing
write, restore, Trash, purge and revocation, with nothing of an inaccessible
document in the list or the snippet. The app follows the device's theme,
System by default, and the e2e runs open light (Playwright's
`colorScheme: "light"`) unless they ask for dark (see "Frontend styling",
"Dark theme"). `pnpm --filter @driftless/backend bench:document-restore` measures
history volume and restore time at the ADR-0017 limits (the ticket's result
records the numbers: none contradicts the limits).

Verification of spaces (ticket spaces/06; ADR-0020).
`collaboration-spaces-process.test.ts` starts a separate backend process on
`driftless_test` and drives it with HTTP and y-websocket clients: the owner
turns the space link on and a member joins by it, a document moved into the
space opens for the member with the space's role and is edited live by both,
a move out closes the member's connection with 4403 and makes the document,
`…/versions` and `…/comments` 404, lowering the space role closes an editor
with 4000, two roles give the higher one (a direct editor keeps access after
the member leaves the space or the document leaves it), removing the member
closes with 4403, Trash hides the document from the member and Restore keeps
its place, purge removes it and only then can the empty space be deleted (409
`space-not-empty` before), and `GET /documents?space=&q=` finds words only in
the space's documents, with no snippet of the owner's other ones. `pnpm
e2e:spaces` (Playwright, `e2e/spaces/`, not part of `pnpm test`, the gate or
CI; ports 3100/3101 as `e2e:history`, users `e2e-spaces-<tag>-`, deleted at the
end by `backend/src/scripts/e2e-spaces-database.ts`; screenshots in
`e2e/spaces/results/`) has an owner create a space and a folder in the
sidebar, move two documents in with "Move to…" (table, then the folder), turn
the link on in "Share space", a member open the link, see the space and edit a
document live with the owner, the owner take it out of the space from the
editor's menu (the member's editor shows "You no longer have access to this
document." and the list loses it), and the owner remove the member (the
member's open space screen goes back to the list without it, no 404 page).
`bench:spaces` was run again on the finished epic and matches ticket 03's
numbers (join 49.8 ms, move in 64.4 ms, room write 0.8 ms during a recompute,
first write of an opened room 34 ms).

Verification of notifications (ticket notifications/07; ADR-0021).
`notifications-process.test.ts` (in `backend/src/packages/notifications/`)
starts a separate backend process in strict mode on `driftless_test` and
drives it with HTTP and y-websocket clients. A separate process has no
`settled()`, so a row is awaited by polling `GET /notifications` (every 200 ms,
5 s at most) and "nothing came" is one read after 800 ms; a read the limiter
refuses with 429 is waited out. Every list the test reads is also checked for
the texts of the comments it wrote, so no answer may carry one. It covers: a
mention and replies reaching a viewer and an editor with no document open,
unread replies of one thread merging into one row with a count and a reply
after a read starting a new row, reading one row and all rows and the count
following; a document link and a raise telling the member once each, a
lowering, a repeat and the owner's own join telling nothing; a space with ten
documents making one `space-access` and no `document-access`, and the removal
from the space taking the item away; a restore in strict mode telling the
editors only (not the viewer, not the owner) and an `already-current` repeat
telling no one; losing access, Trash and purge taking the items away (the
title absent from the answer, the rows back after a restore from Trash, gone
with the purge); a disabled type making no row while the others still come; a
gone actor leaving the item with no name; and the retention purge of a
starting backend deleting expired rows and keeping the rest, under advisory
lock 5005003 (the lock of every test that seeds expired notifications; the
file's backends are also started under it, since a starting backend purges at
once, and it is let go when the backend first answers, not when its boot purge
ends: a short window, not a guarantee). The debt of ticket 03 is covered there too: with a document in Trash
the test calls the real producer in its own process for a reply, a mention
and a restore and finds no row, then restores the document from Trash and
still finds none (the list hides a Trash document's rows, so only a restore
shows a row written wrongly), then calls the same producer on the active
document and finds the rows (the control); removing `trashed_at is null` from
`findReplyRecipientIds`, `findReadableUserIds` or `findEditorIds` makes it
fail. `pnpm e2e:notifications` (Playwright, `e2e/notifications/`, not part of
`pnpm test`, the gate or CI; ports 3100/3101 as `e2e:history`, users
`e2e-notifications-<tag>-`, deleted at the end by
`backend/src/scripts/e2e-notifications-database.ts`; screenshots in
`e2e/notifications/results/`) has an owner and a viewer: the viewer joins by
the document link and the Documents screen's bell shows the access, "Mark all
as read" empties the badge, the owner selects a phrase and types "@Ev" in a
new comment, picks the viewer from the list and sends, the viewer's bell shows
the mention by its own 30 s timer (nothing nudges a page with no document
open), the viewer replies and the owner replies twice (the window gets focus,
as a user coming back to it) and the bell shows "2 new replies from Ada
Owner", opening the mention row marks it read and opens the document, a raise
to editor adds one item with the role, and after the owner removes the viewer
the bell is 0, the popover says "No notifications yet" and neither it nor
`GET /notifications` names the title. `pnpm --filter @driftless/backend
bench:notifications` (labelled users, deleted at the end; needs
`TEST_DATABASE_URL` exported, as the other `bench:*` scripts) gives the reader
500 notifications (450 unread) over 300 documents and 50 spaces in a database
of 100 000 more documents and 100 000 more notifications, and measures the
routes with the read limiter fed a moving clock. Figures of the run (median /
p95, ms): `GET /notifications/unread-count` 2.46 / 3.44 one at a time and 4.64
/ 6.16 with 8 in flight (1634 requests a second, the ADR's 1000 tabs ask for
about 33); `GET /notifications` 6.00 / 7.51 for a page of 20 and 6.48 / 8.56
for 50; `repository.countUnread` 1.35 / 1.94; a write at the cap (insert and
eviction) 3.30 / 5.78. The ADR's target, p95 of the unread count under 10 ms,
holds; the plan reads `notifications_user_unread_index`.

Verification of comments (ticket comments/06; ADR-0019 budgets).
`collaboration-comments-process.test.ts` starts a separate backend process
(strict mode, `driftless_test`) and drives it with HTTP and y-websocket
clients: owner, editor and viewer comment and each open member gets the
`COMMENTS` notice and reads the thread; a TCP relay cuts a connection (the
notices it missed are caught up by the list); restore changes the
`generation` (a thread made with the old one is 409 `generation-changed`,
old threads stay); Trash is 404 for everyone and tells no room, purge removes
the rows; a removed member's connection closes with 4403 and the comments are
404; the 200 / 1000 / 100 limits (seeded rows), 413, 422 and 429; and the text
and the quote of a comment appear in no `documents` column, history version,
search or inaccessible answer. `pnpm e2e:comments` (Playwright,
`e2e/comments/`, not part of `pnpm test`, the gate or CI; ports 3100/3101 as
`e2e:history`, users `e2e-comments-<tag>-`, deleted at the end by
`backend/src/scripts/e2e-comments-database.ts`; screenshots in
`e2e/comments/results/`) has an owner and a viewer: Mod-Alt-M on a phrase, the
thread, its highlight and the count appear for the viewer with no reload, the
reply, typing inside the anchor, deleting all of it ("Detached"), Resolve and
Reopen, no Delete for another's comment, restore ("From before a restore"),
Trash (button and panel gone). The cost script
`pnpm --filter @driftless/backend bench:document-comments` (labelled rows,
deleted at the end) measures the list of 200 open threads, a comment written
while the room writes 955 KB, and the notice reaching 20 connections;
`MEASURE_COMMENT_ANCHORS=1 pnpm exec vitest run
frontend/src/_pages/document-editor/libs/extensions/document-comment-anchors.cost.test.ts`
measures the anchors' decorations (skipped otherwise). Figures of the run
(median, ms): list of 200 threads with 2000-character first comments and 99
replies in 20 of them 13.5 (548 KiB), one thread of 100 comments 5.0; a
comment write 7.2 alone and 16.0 while the room writes (the room's write
19.8 alone, 20.0 with comments: no wait on a lock); notice 5 at all 20
connections about 11 after the request; anchors on 955 KB with 200 anchors
(jsdom): a remote change shifts them by the difference in 12.7 and the
coalesced full recompute takes 36 (the ADR's probe: 116), a local edit 6.4,
the first load of the 200 threads 480-640 once; on 3 KB with 20 anchors 0.3 /
0.1 / 0.4 / 4. The room write, history point and search numbers are those of
their tickets (`bench:document-search-write`, `bench:document-history`).

Verification of attachments (ticket attachments/07; ADR-0022).
`collaboration-attachments-process.test.ts` starts a separate backend process
(strict mode, `driftless_test`, an `ATTACHMENTS_DIR` of the test's own, its
output captured) and drives it with HTTP, y-websocket clients and a TCP relay.
It covers: the owner and an editor uploading and downloading, a viewer
downloading and getting 403 on upload, and a node inserted into the room after
the upload reaching all three clients and the stored content; SVG, HTML and PDF
(whatever `Content-Type` the client names) served only as `attachment` with
`nosniff` and the sandbox CSP, and a PNG named `x.svg` served as a PNG inline; a
name with `../` ending as `_.._…` and never leaving the directory; Trash 404 for
everyone, Restore bringing the file back, a removed member 404; purge deleting
the file from the disk; a history version keeping the node, a restore over a
deleted file leaving the document readable with a 404 download; a starting
backend sweeping an unreferenced row older than seven days, a file with no row
and a stale temporary file, and keeping the row a stored version names; a
backend over a directory that does not exist yet logging no sweep failure; the
file (413 `file-too-large`), picture (413 `image-too-large`), document (409
`document-limit`, by count and by bytes) and owner (409 `owner-quota`) limits;
an upload cut by the relay leaving no row and no temporary file; and a name or
body word reaching no `documents.search_text`, excerpt, search answer or log. The
whole file runs under advisory lock **5005004** (the sweeper tests' key), taken
before any backend starts: a starting backend sweeps every old attachment row of
the shared `driftless_test`, and this file seeds such rows. `document-attachments.test.ts`
holds the two-uploads-at-once tests (one 201 and one 409 at the document's last
place and at the owner's last byte): without `lockDocument` or `lockOwner` in
`DocumentAttachmentService` they fail. `pnpm e2e:attachments` (Playwright,
`e2e/attachments/`, not part of `pnpm test`, the gate or CI; ports 3100/3101 as
`e2e:history`, an `ATTACHMENTS_DIR` made for the run under the system temporary
directory, users `e2e-attachments-<tag>-`, deleted with the directory at the end
by `backend/src/scripts/e2e-attachments-database.ts`; screenshots in
`e2e/attachments/results/`) has an owner and a viewer: a picture from the "/"
menu with its placeholder and progress (the bridge's POST held 2.5 s), the viewer
seeing it with no reload, a text file dropped on the text becoming a card the
viewer downloads (name and content checked), a 26 MiB file refused with the
text unchanged, an offline drop and a drop on a draft before its first edit
refused with their messages, the picture a 404 in Trash, and after Restore and
the owner's delete "File unavailable" in the viewer's reloaded editor. A document
in Trash is static text (no editor), so a broken picture there stays broken.
The measurements of the epic (the sweeper's run on 5 000 rows and the streaming
spike) are in `.scratch/attachments/spec.md`, "Итог эпика".

Verification of account (ticket account/09; ADR-0024).
`account-process.test.ts` (in `backend/src/packages/account/`) starts a
separate backend process on `driftless_test` (an `ATTACHMENTS_DIR` of its
own, `NODE_ENV=development` so the mailer barrel picks `SmtpMailer`,
`SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`) and drives it with HTTP and
y-websocket clients; **it needs Mailpit** (`docker compose up -d`, as every
backend test needs PostgreSQL; `MAILPIT_URL` overrides `http://127.0.0.1:8025`)
and reads the mails through Mailpit's HTTP API (`/api/v1/search?query=to:"…"`,
`/api/v1/message/<id>`), only its own recipients (`account-process-<run>-`),
deleting none. The backend starts under advisory locks 5005004, 5005003 and
5005002, in that order (the sweeper's and the purgers' test keys), let go
when it first answers. It covers: the reset's same 202 for an unknown address
and no mail to it, the one-use link from the mail (`#token=`, a second use 400
`invalid-token`), every session 401 and its open connection 4401, the new
password signing in and the `password-changed` mail; one session ended, then
the others (`{ revoked: 1 }`), the current one 409 `current-session`, a wrong
password 403, the change ending the other sessions (4401) and keeping the
current one; the email change mailing the previous address with the new one
masked and nothing to the new one, no session ended; the avatar seen through a
shared document and a shared space with no document, 404 for a stranger, a
member of nothing of the space's owner and after the document goes to Trash,
the owner's `id` and `avatarVersion` in `GET /documents` and in presence;
the deletion's 422 and 403 refusals, a member's open room 4404, the attachment
and avatar files gone from the disk, the owner's thread in the member's
document left with `author: null`, one `account-deleted` mail; two deletions
at once (one 204, the other 204 or 401, one mail). At the end every mail of
the run is checked: one recipient, the account's own address, no Cc or Bcc,
and no title, document text or name the file made. `pnpm e2e:account`
(Playwright, `e2e/account/`, not part of `pnpm test`, the gate or CI; ports
3100/3101 as `e2e:history`, the backend's mail to Mailpit, an
`ATTACHMENTS_DIR` made for the run, users `e2e-account-<tag>-`, deleted with
the directory at the end by `backend/src/scripts/e2e-account-database.ts`;
screenshots in `e2e/account/results/`) has an owner and an editor: the owner,
signed out, asks for a link on `/forgot-password`, opens it from the mail, sets
a new password and signs in with it; with both on the shared document, the
owner's new name on `/settings` shows in the editor's Documents table at once
and in presence from the owner's next connection; the owner's photo shows in
the table's "Owner" and in presence; the owner deletes the account from the
dialog (summary "Documents: 1, 1 of them shared"), lands on
`/sign-in?status=account-deleted`, the editor's open document says "This
document was deleted." and its reload is the 404 page; the run's mails are the
reset, the password change and the deletion, all to the owner, none naming a
person or the document. Debts closed there too:
`collaboration-restore.test.ts` orders two confirmations of one token through
the room queue (an `already-current` one first spends the token, the second is
`stale`, no `before-restore` version), and `account-deletion.test.ts` orders
two deletions both ways (204 and 401; 204 and 204; one mail each).

Verification of export-import (ticket export-import/09; ADR-0025).
`export-import-process.test.ts` (in `backend/src/packages/document-export/`)
starts a separate backend process on `driftless_test` (an `ATTACHMENTS_DIR` of
its own; no Mailpit) under advisory locks 5005004, 5005003 and 5005002, in that
order, let go when it first answers, and drives it with HTTP, y-websocket
clients and raw `node:net` sockets. It covers: the owner, an editor and a viewer
downloading one document as Markdown and HTML (headers, the HTML's CSP), a
stranger 404, no session 401, a bad `format` 422; Trash: 404 for a member, 409
`document-in-trash` for the owner on the one-document and `selection` routes
(downloads and `preflight=1`) and the `account` export keeping the document
under `Trash/`; a change an open room accepted and has not written yet being in
the export; a zip whose `assets/<id>-<name>` bytes match by SHA-256 and a file
gone from the disk reading "File unavailable" with its line in
`export-report.txt`; 65 preflights of one document leaving all 60 downloads
free and the 61st 429 with `Retry-After`; `account` with `Archive/`, `Trash/`,
a space's folder and nothing of another user's document; `space` for the owner
and a member and 404 for a stranger; 404 and 409 of a set spending no token, 15
preflights spending none, the 11th set in an hour 429, and 404 still going
before 429; a second set of one user while the first is open 409
`export-in-progress` (preflight too, the one-document export unaffected) and
the place freed when the client drops; four sets at once in the process and the
fifth 503 `export-busy` with `Retry-After: 30`, freed after the clients drop.
A held stream is a raw socket that reads the first bytes and pauses (a 24 MiB
file, so backpressure stops the body), a drop is `destroy()` (not the TCP
relay of the history test: nothing is cut mid-bytes, only closed). **Not here**:
the 503 `export-unavailable` of Bun older than 1.4.0 (the version is the
service's constructor option `bunVersion`, with no environment switch, so
`document-export-set.test.ts` keeps it) and the `Sec-Fetch-Site` rule (it lives
in the Next route handler, which this process does not run: the e2e run holds
it). `pnpm e2e:export-import` (Playwright, `e2e/export-import/`, not part of
`pnpm test`, the gate or CI; ports 3100/3101 as `e2e:history`
(`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`), an `ATTACHMENTS_DIR` made for the
run, users `e2e-export-import-<tag>-`, deleted with the directory at the end by
`backend/src/scripts/e2e-export-import-database.ts`; screenshots in
`e2e/export-import/results/`) has an owner: a picture added from the "/" menu,
"Markdown (.md)" and "HTML (.html)" from "More options" (the archive unpacked
with `unzip`: `assets/<id>-chart.png` equal to the file, the text), the print
page in print media, then on the screen of the owner's space "Import…" of a
`.md` with a level-4 heading ("created with changes: 1 heading became level
3"), a `.docx` with a picture and the Markdown zip just exported (each
picture a new attachment id, the old id in no new document's content), a file
over 5 MiB refused with "not created: this file is larger than 5 MiB" while the
next file is created, the account export from the delete dialog ("Download
your documents first", nothing deleted), and the route `GET
/api/documents/<id>/export` answering 403 to `Sec-Fetch-Site: cross-site` and
`same-site`, 204 to `same-origin` and 401 without a session.

Verification of google-sign-in (ticket google-sign-in/07; ADR-0026).
`google-sign-in-process.test.ts` (in `backend/src/packages/google-sign-in/`)
starts two separate backend processes on `driftless_test` (an
`ATTACHMENTS_DIR` of their own, `NODE_ENV=development` so the mailer is the
SMTP one, output captured) under advisory locks 5005004, 5005003 and 5005002,
in that order, let go when each first answers: one with `GOOGLE_*` pointing at
the fake OpenID provider (`createFakeOidcProvider()`, started in the test's own
process on 127.0.0.1), one with none. **It needs Mailpit** (`docker compose up
-d`; `MAILPIT_URL` overrides `http://127.0.0.1:8025`), read through its HTTP
API for the run's own recipients (`google-sign-in-process-<run>-`) only. The
calls are those of the frontend's route handlers: `POST /auth/google/authorization`,
the provider's `authorize(url)`, then `POST /auth/google` (and, for the
settings, `POST /account/google/pending`), driven with HTTP and y-websocket
clients (closes 4401). It covers: with no `GOOGLE_*` `GET /auth/google` is
`{ enabled: false }` and every other Google route 404; a new address 201 with
no password (`hasPassword` false, the identity row, password sign-in the 401
of an unknown address), and the same `sub` 200 into the same account after the
account's address was changed; a bad nonce, `aud`, issuer, signature, key,
`alg` (none and HS256), expiry, a missing nonce, a client nonce or PKCE
verifier that is not the token's, `email_verified: false` (422) and a failing
provider (502), each with no session, no user and no identity; a taken
address as 409 `link-required` with nothing written, the link's wrong password
the 401 body of sign-in, the right one a session and the `google-linked` mail
with the masked address, the link spent (404 `link-expired`), "Forgot
password?" the ordinary reset mail, and the three 409s of the link
(`already-linked`, `account-changed`, `identity-taken`) with nothing written;
an account with no password refusing the email change, the deletion, the
password change and the disconnect with 409 `password-required`, writing
nothing, and "Set a password" by mail (the link from Mailpit sets it, ends the
session and closes its connection with 4401, works once, a second request is
409 `password-already-set`); the link in the settings (pending, wrong
password 403, then the password) and the disconnect (wrong password 403, then
204: the other session's connection closed with 4401, the current one alive,
`google-linked` and `google-unlinked` mails, a second disconnect 409
`not-linked`); the deletion of the account removing its identity; and the
limiters: 429 with `Retry-After` on `authorization` (60 a minute per address),
`POST /auth/google` and `link` (the shared sign-in address bucket of 20) and on
`/account/google/pending` (the profile bucket) and `link` / `disconnect` (the
shared password bucket). At the end every mail of the run is checked (one
recipient, the account's own address, no Cc or Bcc, no Google name, subject,
address or code) and so is everything the two processes printed (no code,
token, `sub`, address or name; the captured output holds the
`id-token-rejected` event, so the capture works). `pnpm e2e:google-sign-in`
(Playwright, `e2e/google-sign-in/`, not part of `pnpm test`, the gate or CI;
ports 3100/3101 as `e2e:history` (`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`),
the fake provider as its own process on 3102 (`E2E_GOOGLE_PORT`, the script of
`pnpm --filter @driftless/backend google:fake-provider`), the backend's mail
to Mailpit, users `e2e-google-sign-in-<tag>-`, deleted at the end by
`backend/src/scripts/e2e-google-sign-in-database.ts`; screenshots in
`e2e/google-sign-in/results/`) runs six tests in order: "Continue with Google"
on `/sign-up` after another user signed in with the form (documents open,
`meta.lastUser` of `driftless-local-copies` and the session marker of
`driftless-offline` name the new user, the account has no password) and the same
Google signing in again to the same account; an address that has a password
(the link screen names it, Cancel deletes the `google-link` cookie, a wrong
password is an alert, the right one signs in, the `google-linked` mail); the
provider's `access_denied` (`google-cancelled`) and a tampered `state` on the
callback (`google-failed`, no session); `/settings` of an account with no
password ("Set a password first" in Email and Delete account, "Email me a
link", the mail's link opened in a browser with nobody signed in, the new
password signing in, the first session ended); `/settings` of an account with a
password (Connect Google through the flow and the password, "Google: <address>",
Disconnect by the password, "Not connected", the other session's token 401);
and the mails of the run (one recipient each, no Google name, address or
`sub`). Google off in the browser (no buttons) is not run: it needs a second
frontend and backend, and the process test holds the backend's side. Known
limit found there: a signed-in browser that opens a "Set a password" link and
confirms it goes to `/sign-in` with no `status` line, since its own session was
ended by the confirmation and the proxy redirects it on first.

Comparing two versions of a document (ADR-0027; ticket version-diff/02;
`shared/src/packages/documents/libs/helpers/diff-document-content/`; the markup,
the panel and the two entries are "Changes view of two versions" below).
`diffDocumentContent(before, after, { limits? })` is pure TypeScript with no DOM
and no dependency (an own Myers O(ND), not jsdiff), exported from `@shared/index`
beside `contentToMarkdown`. It takes two validated `DocumentContent`s and answers
`DocumentDiff`: `blocks` (`equal`, `insert`, `delete`, or `modify` with `before`,
`after`, `formatting` and a `body` of `text`, `children`, `lines`, `atom` or
`replaced`), `summary` (`insertions`, `deletions`, `formatting`) and `limited`.
Text of the later side is the `equal` and `insert` parts, text of the earlier one
the `equal` and `delete` parts. **Levels**: top-level blocks by Myers over the
canonical JSON of each node (interned to integers, so equality is exact, not a
hash); the blocks between two equal anchors are a window, paired by a second Myers
over the node's type (an image or a file also by `attachmentId`; the heading
level, alignment, code language and every other attribute never stop a pair, their
change is `formatting: true`); containers (quote, callout, lists, items, table,
rows, cells) recurse over their children, a `tableHeader` is never paired with a
`tableCell`; a paragraph or heading is tokens (word, digits, whitespace, one other
code point, `hardBreak` as `"\n"`) joined across grapheme boundaries
(`Intl.Segmenter`, run only on text that has a joining character), marks compared
as a signature, so bold or a new link `href` is `formatting`, never marked text;
a code block is lines (a changed line is a deletion and an insertion). A moved
block is a deletion and an insertion; repeated equal blocks take whatever shortest
alignment Myers finds (`["", "x", ""]` to `["x", ""]` deletes the first
empty block, held by a test). An exhaustive `switch` with a `never` default over
all 20 node types (`getNodeShape`) and all 7 marks (`getMarksSignature`) makes a
new node or mark without a branch a `tsc` error. **Limits**
(`DOCUMENT_DIFF_LIMITS`, overridable through `limits`, deterministic by content):
`blockMaxD` 5000 (edit distance of one block sequence or window), `wordMaxD` 3000
(one block's tokens or code lines), `wordBudget` 20 000 000 (sum of D² of all token
and line runs; a run that gave up counts its D²), and a lower bound (`n + m - 2 ×
shared`) that skips Myers when it is already over the limit. Past a word limit the
block is `{ type: "replaced" }`; past `blockMaxD` the common start and end stay
`equal` and the rest is paired by position within a type; both set `limited`. Cost,
`pnpm --filter @driftless/backend bench:document-diff` (no database; the generator
of `bench:document-history` and a mixed document of the same size, ADR-0027's
scenarios; figures in the ticket's result): on a 955 KB document a one-word edit
and 10 % of the blocks take about 15-45 ms (median), a rewrite of nearly everything or the work
limit reached about 55-135 ms, the worst p95 160 ms (Bun and Node, a laptop).

Changes view of two versions (ADR-0027, decisions 3, 5 and 6; ticket version-diff/03;
`document-version-preview/document-version-changes.tsx`, `hooks/use-document-version-diff.hook.ts`,
`helpers/build-diff-document.helper.ts`, `extensions/document-diff.extension.ts`). "Compare with" in the
version history panel now opens "Changes": one document with the later version's text, what was inserted,
what was deleted where it was, and blocks whose formatting changed; the old two columns are "Side by
side" behind a "Changes" / "Side by side" switch (`aria-pressed`, "Comparison view" group, "Changes" is the
default). The pair is ordered earlier to later by `historySequence` whichever was opened first ("Earlier:",
"Later:"). Both sides must be ready and compatible: a version with `compatible: false` is never compared, the
panes explain it as before. `useDocumentVersionDiff` calls `diffDocumentContent` on the **main thread**
(no Web Worker, decision 5) one frame and one task after "Comparing…" (`role="status"`) is drawn; the result
is kept with the two contents it was made for and shown only while they are the ones asked for, and the
timers are cancelled on a change or unmount, so a late result never applies. `buildDiffDocument` turns the
`DocumentDiff` into Tiptap JSON: parts carry the marks of the side they came from (text characters are
re-read from the `before` and `after` nodes), a wholly inserted or deleted block gets `diff` /
`diffChange` attributes and every text piece in it the `diffInsert` / `diffDelete` mark, a block whose
formatting changed gets `diff: "modify"` and `diffFormatting`, a `replaced` body is a deleted and an inserted
block, a code block's changed lines are marked whole. A deleted node is drawn as it is, though the later
schema would not allow it there (a table row, a checklist item, a picture: the static render does not check
content). A **change** (what "Change 3 of 12" counts) is a run of changed parts and blocks with nothing equal
between them, a replaced word one change; a block changed only in formatting is its own change. **The marks
are the preview's alone**: `DIFF_EXTENSIONS` (marks `diffInsert` / `diffDelete`, global block attributes
`diff`, `diffFormatting`, `diffChange`) are added to the preview's extension list next to
`getDocumentExtensions("", { isEditable: false })` and are not in `getDocumentExtensions`, so the editor, the
content schema, `document-schema-sync.test.ts`, the backend, history, search and export never see them
(`get-document-extensions.test.ts` holds it). `StaticDocumentContent` draws the marks with a `markMapping`
(`DiffPiece`: the static renderer takes no sibling next to a mark's content in `renderHTML`) as `<ins
data-diff="insert">` / `<del data-diff="delete">`, and on the first piece of a run a visible "+" / "−"
(`aria-hidden`) and the hidden text "Inserted: " / "Deleted: " (`sr-only`; this is the spec's variant, not the
ADR's CSS alternative-text `content`, which no screen reader was available here to check); its hand-drawn
blocks (paragraph, heading, task item, code block) pass the block attributes on, `DocumentImage` and
`DocumentFile` merge them into their root (`mergeDiffAttributes`). Look (`globals.css`, tokens
`--diff-insert`, `--diff-delete`, `--diff-insert-mark`, `--diff-delete-mark` with the contrast figures,
recomputed and equal to the ADR's): a double underline for an insertion and a double line through for a
deletion (the author's own underline, strike and `mark` highlight stay single and keep their colours), a bar
in the margin of a wholly inserted or deleted block, a dotted underline and "Formatting changed" on a block
whose formatting changed, and in forced colours a 1px solid `CanvasText` frame for an insertion and a dashed
one for a deletion (the author's `mark` stays `Mark` / `MarkText` inside it). Above the document, a summary
"N insertions, M deletions, K formatting changes" (`role="status"`; "No changes between these versions" when
all three are 0), "Previous change" / "Next change" (round, so the last goes to the first) with "Change 3 of
12"; a step marks the pieces of the change `data-current-change`, scrolls to it and focuses its first piece
(`tabindex="-1"`); "Too many changes to show word by word" when the work limit was reached. The
measurement in the browser of ticket 05 is not here. **Two more entries** (ADR-0027, decision 7 (b) and (c);
ticket version-diff/04; `helpers/get-current-document-content.helper.ts`, `useDocumentVersionHistory`'s
`compareWithCurrent` / `showPrevious` / `hidePrevious`, `compareSource`): "Compare with" lists "Current
document" first, while the page's first sync is done (`collaboration.isSynced`). Choosing it reads the page's
Y.Doc **at that moment** (`getCurrentDocumentContent`: `yXmlFragmentToDocumentContent`, `repairDocumentContent`,
`documentContentValidationSchema`, `sanitizeDocumentContent`, as `buildDocumentCopy`; this tab's unsent changes
are in on purpose, no request is made, the Y.Doc is only read) and draws the Changes view version → current,
with "Current document, as of <time> UTC" and "Refresh", which reads it again; a Y.Doc the schema refuses is
"Couldn't read the current document" and no diff. That comparison has no "Side by side" (the current side is no
version). "Show changes in this version" in the preview of a compatible version is a toggle (`aria-pressed`): it
**asks the server** for the nearest earlier version the caller may read (`documentVersionsListAction(documentId,
before=<historySequence>, pageSize=1)`, now with an optional `pageSize`), never looks in the loaded page, since
the newest version of a page has no neighbour in memory, then reads that version as any compared one; an empty
answer is "This is the earliest version you can see" with no diff (a viewer's `historyFloor` is applied by the
server), 403 and 404 drop the panel as every history call does, another error shows "Try again". Choosing
another "Compare with" entry, Back, a delete of the compared version or a restore refusal resets the second side;
the lookup and the version's read share the second side's token, and every answer is also checked against the
hook's `epoch`, so one that returns after the selection, the panel or the document changed is dropped. Tests: `build-diff-document.helper.test.tsx`,
`use-document-version-diff.hook.test.tsx`, the "comparison view" cases of `document-version-history.test.tsx`.

Verification of version comparison (ticket version-diff/05; ADR-0027). `pnpm
e2e:version-diff` (Playwright, `e2e/version-diff/`, not part of `pnpm test`, the
gate or CI; ports 3100/3101 as `e2e:history` (`E2E_FRONTEND_PORT` /
`E2E_BACKEND_PORT`), backend in strict mode, `driftless_test` migrated first,
users `e2e-version-diff-<tag>-`, deleted at the end by
`backend/src/scripts/e2e-version-diff-database.ts`; screenshots and
`timing.json` in `e2e/version-diff/results/`, git-ignored) runs two tests. The
first has an owner and a viewer: the owner names "Draft one", replaces a word,
makes another bold, deletes a paragraph and a table row (Tiptap commands run in
the page, real Yjs changes) and names "Draft two"; "Compare with" opens the
Changes view with its summary numbers, `ins` / `del` with the "+" / "−" signs
and the "Inserted: " / "Deleted: " texts, "Formatting changed", "Next change"
through every change and round to the first, "Side by side" and back with the
same summary; the "Current document" entry after one more edit and its "Refresh"
after another; "Show changes in this version" as a toggle and "This is the
earliest version you can see" on the starting version; a viewer who joined by a
link after the named versions sees only the versions from the join on (no "Draft
one", "Draft two" or "Starting version" in the list or in "Compare with") and
gets the earliest-version message on their first; and with `forcedColors:
"active"` an insertion has a solid and a deletion a dashed 1px frame. The second
times the view on a 955 KB document (7300 paragraphs, 969 816 bytes of JSON, the
generator of `bench:document-history`): a Node client (`room-client.ts`, a real
ticket and `y-websocket`) writes into the room, versions are named through the
API, and the page measures from the pointer release on "Changes" to the second
animation frame after the summary and the markup are in the DOM (both versions
already in memory), and `diffDocumentContent` alone is run in Chromium from a
bundle of the shared source on the same two contents. The browser figures,
median / p95 in ms, are in the ticket's result: the function stays inside the
ADR's budget (an ordinary edit median 18.1 against 50; the work limit reached,
median 87.5 / p95 101.6 against 200 / 300), while the whole choice-to-markup
time is dominated by drawing the static document (about 260 ms for a one-word
edit, about 3.5 s when every block is rewritten and 14 600 blocks are drawn).

Comments storage and API (ADR-0019; ticket comments/02;
`backend/src/packages/document-comments/`, `shared/src/packages/document-comments/`;
migration `0014`). Tables `document_comment_threads` (anchor as two Yjs
relative positions in `bytea`, each at most 256 bytes, `quote` at most 200
characters, the document's `generation` at creation, `status` `open` /
`resolved` by a check, `author_id` / `resolved_by` `ON DELETE SET NULL`,
`version`, `request_id`; `document_id` cascades, so purge removes them) and
`document_comments` (`thread_id` cascade, `author_id` set null, `body`,
`request_id`, `edited_at`); unique `(document_id, author_id, request_id)` and
`(thread_id, author_id, request_id)` make a retry idempotent. Nothing is
added to `documents`, content, history or search. Routes under
`/documents/:id/comments`, all behind `sessionPlugin`, bodies at most 16 KiB
(413 before the read), a body that fails the `z.strictObject` schema 422:
`GET /` (`status=open`, the default, answers every open thread; `status=resolved`
pages of `pageSize` 1-50, default 20, by `(updated_at, id)` descending with the
opaque `before` / `nextCursor`; the answer carries the document's current
`generation`), `GET /:threadId`, `POST /` (201, a repeated `requestId` 200 with
the same thread), `POST /:threadId/comments` (the same), `PATCH
/:threadId/comments/:commentId` (the comment's author only), `DELETE` of a
comment (204: the author's own, any for the owner; the first comment is the
thread: the owner, or its author while no one else replied, else 403),
`POST /:threadId/resolve` and `/reopen` (owner, editor, the thread's author;
a repeat into the state reached is 200 with no write). Every member with
access, viewer included, reads and comments; Trash is 404 for everyone, the
owner too, archive changes nothing, a thread of another document is 404, a
user who is not a member any more is 404 on the next request. The access is
read in the request's transaction without locking the `documents` row (a lock
would hold the room's writes). Limits are checked under
`pg_advisory_xact_lock(hashtextextended('document-comments:<documentId>', 0))`
before any insert, then the thread row `FOR UPDATE` (document first, then
thread): 200 open and 1000 threads, 100 comments per thread; refusals are 409
with `code` (`DocumentCommentErrorCode`: `generation-changed`, `thread-limit`,
`total-limit`, `comment-limit`, `thread-resolved`, `operation-conflict`). The
anchor positions must decode with `Y.decodeRelativePosition`, encode back to
the same bytes and point into `"default"` or one of its elements, else 422.
Writes are limited to 30 a minute per user by an in-process `TokenBucket`
(`backend/src/libs/packages/token-bucket/`, moved from the collaboration
websocket package, which re-exports it): 429 `{ message }` with `Retry-After:
2`; idle buckets are swept after a minute. **Order of refusals for a write**
(ticket debt-cleanup/05): the request only peeks at its bucket first (empty:
429 at once, no database); the token is spent inside the write's transaction,
after the access check (404, 403) and the lookup of a repeated `requestId`,
so a 404 and a repeat (200 with the same result, also a resolve or reopen into
the state already reached) cost no token, and the 31st real write in a minute
is 429. Each real write raises the thread's
`version` and `updated_at`; `DocumentCommentService` then calls the optional
`IDocumentCommentListener.onCommentThreadChanged({ documentId, threadId,
version, deleted })` after the commit (the collaboration barrel connects the
room registry with `setChangeListener` since ticket 03, which sends the
`COMMENTS` room notice, "Real-time editing" below; a throwing listener is logged with
`toSafeLogEntry` and changes no answer). Answers carry `author: { id,
fullName } | null`, never an email.

Mentions in comments (ADR-0021, decision 5; ticket notifications/04; table
`document_comment_mentions`, migration `0018`, model
`document-comment-mention.model.ts`). The body stays plain text with the
`@Name` as typed. The thread-create, reply and edit requests take an optional
`mentions: [{ userId, start, end }]` (`z.strictObject`, at most
`DocumentCommentLimit.MENTIONS_MAX` = 20, `[start, end)` in **code points of
the trimmed body**, none empty, none overlapping, all inside the body; a
violation is the schema's 422 `{ message: "Invalid comment payload" }`, no
`code`); a missing field is no mentions, and an edit **replaces** the
comment's mentions whole (no field clears them). Every comment of an answer
carries `mentions: [{ userId, start, end }]` (ids and ranges, no name or
email). The table is `(comment_id, user_id, range_start, range_end)` with a
primary key `(comment_id, range_start)`, an index `(user_id)`, cascades on the
comment and the user and `check (range_start >= 0 and range_end > range_start
and range_end <= 2000)`; one user may stand in several ranges. The service
checks, in the write's transaction, after the repeat and limit checks and
without locking the document row, that **every** `userId` of the request
reads the document now (the owner or a `document_members` row, a member
through a space included): otherwise 422 `{ code: "invalid-mention", message }`
through `DocumentCommentUnprocessableCode` (`shared`, a list apart from
`DocumentCommentErrorCode`, whose every value the controller answers as 409; the
controller answers the new one as 422 through `HTTPException` and keeps it
out of `CODES`). The message names no document and says nothing about whether
such a user exists: "no such user" and "no access" are one answer, and
nothing is written. The mentions are written (`replaceMentions`: delete, then
insert) in the comment's transaction under the same locks. The service
computes `addedMentionIds` itself (a thread and a reply: every distinct
mentioned user; an edit: the users in the new set and not in the old one) and
passes it in `onCommentWritten`; a repeated request writes and tells nothing.
`GET /documents/:id/mentionable?q=` (`DocumentCommentService.mentionable`, the
comments controller; every role with access, a viewer too; Trash, an unknown
and a malformed id 404): `{ items: [{ id, fullName }] }`, never an email, at
most `NotificationLimit.MENTIONABLE_MAX` = 10, the owner and the members
without the caller, whose `full_name` has a **word starting with `q`**
(`ilike 'q%' or ilike '% q%'`, `escapeLikePattern`, so `%` and `_` are
literal), ordered by `full_name collate "und-x-icu"`, then `id`; `q` is 0–100
code points without control characters, absent or empty lists the first ten,
a bad or repeated `q` or any other key is 422 `{ message: "Invalid mention
query" }`. Its limiter, 120 a minute per user (`NotificationLimit.
MENTIONABLE_PER_MINUTE`), is the comments package's: a second bucket map next to
the write buckets in `DocumentCommentService`, 429 with `Retry-After: 1`
(`DocumentCommentError` carries `retryAfterSeconds`, 2 for a write); the order
of refusals is the schema (422), the limiter (429), access (404). An edit
that keeps a mention of someone who has since lost access is refused as a
new one would be (every `userId` is checked, not only the new ones).
The comment response schema now requires `mentions`, so deploy the backend and the frontend together.

Comments panel (ADR-0019; ticket comments/04;
`frontend/src/_pages/document-editor/libs/components/document-comments-panel/`,
`frontend/src/packages/document-comments/`). The top bar has a "Comments"
button (`DocumentCommentsButton`, after "Version history", a speech-bubble
icon, named "Comments, 3 open" once the open threads were read; `title`
names the shortcut, Ctrl/Cmd-Alt-M, and says why no thread starts without a
selection). It is for every role, a viewer included, and absent on a draft, in
Trash and once the connection ended for good (`signed-out`,
`session-changed`, `access-revoked`, `deleted`, `trashed`). The state lives in
`DocumentCommentsProvider`, inside `DocumentSaveProvider` on a stored
document's page: the threads (`useDocumentComments`), whether the panel is
open, the thread being started and every text typed and not sent. It never
unmounts on a status change (the editor below would remount); it only turns
its context to null and drops everything, and an answer still out lands
nowhere (an epoch, as in the history panel). The workspace gives it its
editor (`useRegisterCommentsEditor`). A click or the shortcut opens the panel
and, when the selection can carry a thread, starts one: `getCommentAnchor`
(`libs/helpers/`, imported from its own file, not the barrel: it loads
y-tiptap) turns the selection into two Yjs relative positions
(`absolutePositionToRelativePosition` over y-tiptap's `ySyncPluginKey` state,
`encodeRelativePosition`, standard base64) and the quote (the text on one
line, control characters dropped, at most 200 code points cut on a grapheme
with an ellipsis); an empty selection, one in or reaching the document's
title, one with no text and an editor without the Yjs binding give `null`.
Without a selection the button only opens the panel to read. The panel is an
`aside` "Comments" beside the text from 1024px (the workspace's scroll area
and the panel share a row) and a shadcn `Sheet` below it. Tabs "Open" (every
open thread, in the order of its text, then "Detached": "Comment anchors
in the text" below) and
"Resolved" (pages of the server's size, "Load older", read when the tab is
first opened). A thread shows the quote, its comments (full name, "You",
"Deleted user", `getRelativeTimeLabel`, "(edited)"), `white-space:
pre-wrap` text (never HTML), "Show N more comments" for a summary whose
other comments are not loaded (the list carries only the first one, the
thread is read on demand), a reply box, "Resolve" / "Reopen" (owner, editor,
the thread's author), and for a comment's author "Edit" and "Delete" (the
owner may delete any; the first comment is the thread: "Delete thread",
the owner's, or its author's while nobody replied) behind an `AlertDialog`.
The buttons follow ADR-0019's rules, and a refusal the server still makes
(403 on a write, a limit, `thread-resolved`) is shown in the thread or the
field, with the text kept; a 404 of a thread removes it. A field is
`aria-disabled` and read-only while its call is out; success is shown only
from the server's answer (the thread is added from it, version rule below)
and spoken in a polite `role="status"` line; focus goes to the new thread, to
the field after a reply, to the thread after an edit and to the panel's
heading after a deletion or a resolve. The text of every field lives in the
provider, so closing the panel loses nothing, and `beforeunload` asks while
any holds text nobody sent (`DocumentSave.setHasUnsentCommentText`; an edit
left as it began is not text; the Reload without a prompt still goes
through). The `requestId` of a new thread or a reply is made with its draft
and kept until the call is answered for good, so "Try again" after an
unknown outcome (`unreachable`) repeats the same request and makes at most
one comment; `operation-conflict` makes a new one. A new thread carries the
page's `generation` (`DocumentSave.getGeneration`, the one the Y.Doc
belongs to); before the first ticket named it nothing is sent, and
`generation-changed` says "This document was restored. Select the text
again." Live updates: the hook subscribes with `subscribeToComments`; a
notice reads that thread (`GET`) unless the held version is not older, a
thread is applied only when its `version` is greater than the held one (so
a late answer or an old notice never undoes a newer state), a deleted
notice or a 404 removes it, every sync (the first and after a reconnect)
and the opening of the panel read the open threads whole (and the resolved
ones if their tab was opened), and what the answer no longer holds is
removed, except what changed (a notice, a write's answer, a single read)
after that read started: such changes are numbered, so an older list answer
neither deletes a thread made meanwhile nor brings back one deleted meanwhile.
The button's count therefore needs no open panel; closing the
panel drops answers still out and reads the open threads again. A 404 or 403
of a read drops everything and the panel says "You no longer have access to
this document's comments." The actions
(`documentCommentsListAction`, `…ThreadGetAction`, `…ThreadCreateAction`,
`…ReplyAction`, `…EditAction`, `…DeleteAction`, `…ResolveAction`,
`…ReopenAction`) go through `requestDocumentComments`, which checks the ids
as UUIDs, the body with the shared schemas and the answer with the shared
response schema, and maps 403, 404, 413/422, 429 and the `code` of a 409 to
`DocumentCommentsFailure` (`forbidden`, `not-found`, `invalid`,
`rate-limited`, `generation-changed`, `thread-limit`, `total-limit`,
`comment-limit`, `thread-resolved`, `operation-conflict`, and, since ticket
notifications/06, `invalid-mention`, the 422 `code` of ADR-0021); a call that
never reached the backend is `unreachable`, whose outcome is unknown.

Mentions in the comments panel (ADR-0021, decision 5; ticket notifications/06;
`comment-field.tsx`, `comment-mention-list.tsx`, `comment-body.tsx` in
`document-comments-panel/`, `libs/helpers/comment-mentions.helper.ts`,
`libs/hooks/use-mention-candidates.hook.ts`). The body stays plain text; no
Tiptap node and no change to the document schema or `getDocumentExtensions`.
"@" at the start of a text or after whitespace, in any comment field (a new
thread, a reply, an edit; a viewer's too), opens a list of the people
`mentionable` returns (`documentCommentsMentionableAction`: the id checked as
a UUID, `q` with the shared schema, the answer with the shared one, the
seconds of a 429's `Retry-After` carried as `retryAfterSeconds`). The list is
the editor's "/" menu pattern: a shadcn `Popover` on the field, focus never
leaves the text, the field keeps its `textbox` role and gets `aria-controls`,
`aria-autocomplete="list"` and `aria-activedescendant` while it is open, the
arrows move the choice around the ends, Enter or a click chooses (Mod-Enter
still sends), Escape closes it and keeps the typed text (and the "@" stays
closed until the caret leaves that word), and a polite line says "N people
found" / "No one found". The query is what stands between the "@" and the
caret, no whitespace allowed (a name is found by the start of any of its
words), at most 100 code points; it is asked 200 ms after the last keystroke
(`COMMENT_MENTION_RULE.SEARCH_DELAY_MS`), and only the answer to the query on
screen counts (while a newer one waits the list is "Searching…" and empty, so
Enter never picks from an older query). A 429 is shown as nothing: the same
query is asked again after the `Retry-After` seconds (100 ms to 5 s, five
times at most, then "Couldn't load people"). A choice writes `@Full Name ` and
keeps a mention over the name; the person's email is never seen. The mentions
live with the text in the provider's drafts (`CommentDraft.mentions`, ranges in
UTF-16 indexes of the field's text, so closing the panel loses neither), and
`applyMentionTextChange` keeps them in step with every change: text typed or
deleted inside a range, a selection replaced over it, or a letter or digit
joined to its end drops that mention (`@name` typed with no choice never was
one), text before it only moves it. A send converts them
(`toCommentRequestMentions`): the body is trimmed first, as the schema does,
and every range is in **code points** of the trimmed body (a surrogate pair is
one point), so an emoji and leading spaces do not shift a mention. Create,
reply and edit all send `mentions`; an edit always sends the current set,
starting from the comment's own (`fromCommentMentions`), since an edit with no
`mentions` wipes the stored ones. A retry after `unreachable` sends the same
body, mentions and request id. A 422 `invalid-mention` names nobody, so the
field asks again who may be mentioned (`pruneInvalidMentions`: one search per
person, by the name written in the text; the caller is never searched, since
`mentionable` leaves them out), drops every mention of a person the answer
does not hold, takes a new request id and sends once more, the text untouched;
when nothing was dropped, or the check itself failed (a 429 is waited out
once), the field shows "Not everyone you mentioned can see this document" and
keeps the text and the mentions. A comment that went through with mentions
dropped says so in the polite line. A sent comment draws the mentioned text
as `<mark>`s by the ranges of the answer (`CommentBody`, `white-space:
pre-wrap`, the text cut into React text nodes, never HTML), the signed-in
user's own mention yellow and bold (`data-mention="self"`), the others blue;
forced colours use `Mark` / `MarkText`.

Comment anchors in the text (ADR-0019, decisions 2 and 13; ticket comments/05;
`libs/extensions/document-comment-anchors.extension.ts`,
`libs/helpers/resolve-comment-anchor.helper.ts`,
`libs/helpers/get-comment-anchors-store.helper.ts` in
`frontend/src/_pages/document-editor/`). `DocumentCommentAnchors` is added
by `getDocumentExtensions` only with `collaboration` (a viewer's editor too);
the static render and the version preview never get it, and it adds no node,
mark or Y.Doc content, so `getJSON()`, history and search never see a
comment. It keeps the open threads' anchors as inline `Decoration`s
(`span.comment-anchor[data-thread-id]`, the thread current in the panel also
`comment-anchor-active`). The page tells it the open threads and the page's
generation through the editor's storage (`getCommentAnchorsStore(editor)`,
which only reads `editor.storage`, so the panel does not load the extension:
`setThreads`, `setActive`, `getSnapshot`, `subscribe`, `getThreadAt`). Places:
`resolveCommentAnchor` is the inverse of `getCommentAnchor` (base64,
`decodeRelativePosition`, `relativePositionToAbsolutePosition` over
y-tiptap's mapping). A thread is **Detached** when both ends are found and
`start >= end` ("The commented text was deleted"), when an end is `null`
(its element has not arrived, or a whole block or table cell holding it was
deleted: "The commented text was deleted or is not available"), or when its
`generation` is not the page's ("From before a restore"; a null generation,
before the first ticket, detaches nothing). It is reversible: Undo or a late
update brings the thread back to its text and to its place in the panel.
Cost (ADR-0019's probe: about 116 ms for 200 threads on 955 KB): a local edit
moves the places through `tr.mapping` alone and never reads the Y.Doc (a
collapse to nothing asks for one recompute to find the reason); a change
from the Y.Doc (another client's, Undo, the server's repair; `isChangeOrigin`,
which y-tiptap makes a whole-document replace) moves them by the difference
of the two documents (`findDiffStart` / `findDiffEnd`) at once and coalesces
the full recompute into one `COMMENT_ANCHOR_RECOMPUTE_DELAY` = 250 ms after
the first change of a series; a new thread list recomputes in the next
microtask; the same list again, or no change, does nothing. The timer and
the microtask do nothing after the editor is destroyed. Ticket comments/06
measures it again on large documents. The start edge of an anchor includes a
character inserted exactly at it and the end edge does not (a Yjs relative
position without `assoc`). Styling (`globals.css`): tokens `comment-highlight`
and `comment-highlight-active` (a teal, drawn at 60% so a highlight or a
presence selection under it shows; contrast figures in the comment next to
`--highlight-*`) and a dotted underline, solid for the current thread; forced
colours keep only the underline (`CanvasText`, thicker for the current
one). The panel shows the open threads in the order of their text
(`orderOpenThreads` in the provider), then a "Detached" group with the
reason and the quote; a detached thread can still be answered and resolved.
Text and panel are linked both ways: a caret in an anchor, a click on one
or focus inside a thread makes it current (`aria-current="true"` on its
`article`, scrolled into view in the panel); the quote of a thread with a
place is a button, "Show “…” in the text", which selects the text in the
editor and scrolls to it (no focus move); Mod-Alt-J (`code` `KeyJ`, only
while focus is in the editor and the caret is in an anchor) opens the panel
and focuses that thread, Escape inside a thread puts the caret back at the
start of its text. A polite `aria-live` line of the provider says "New
comment from <name>" when a room notice brings another user's thread this
page did not hold (`useDocumentComments`' `onForeignThread`: not one's own,
not what a full read brought in, not a repeat). The restore dialog says
"Comments on text that changes will be shown as detached."

Spaces and folders storage and API (ADR-0020; ticket spaces/02;
`backend/src/packages/spaces/`, `shared/src/packages/spaces/`; migration
`0015`). Spaces group a user's documents; ticket spaces/03 adds the space's
members and link ("Space access and the recompute of roles" below). Tables `spaces`
(`owner_id` cascades on user delete, `name`, dates) and `space_folders`
(`space_id` cascades, `name`, dates, unique `(id, space_id)`); `documents`
gains nullable `space_id` and `folder_id`, index `documents_space_id_index`.
A document has one place: outside every space (both `NULL`, as before), a
space's root (`space_id`), or a folder of that space (both). The database
holds it: `space_id` is a foreign key with `NO ACTION` (checked at the end of
the statement, so deleting a user removes documents and spaces together,
while deleting a space that still holds a document fails), the composite
foreign key `documents_folder_space_fk (folder_id, space_id) →
space_folders(id, space_id)` makes the folder lie in the document's space, and
the check `documents_folder_requires_space` closes the gap of a folder with no
space (`MATCH SIMPLE` skips a row with a `NULL` column). That a document's
owner is its space's owner is not a foreign key: the move reads the target
among the caller's own spaces. One level of folders, no access of their own.
Routes behind `sessionPlugin`, bodies at most 4 KiB (413 before the read),
bodies by `z.strictObject` (422 `{ message: "Invalid space payload" }`): `GET
/spaces` (the caller's spaces, oldest first, each with its folders), `POST
/spaces` (201), `PATCH /spaces/:id`, `DELETE /spaces/:id` (204; only a space
with no document in any state, Trash and archive included, else 409
`space-not-empty`; its folders go by cascade), `POST /spaces/:id/folders`
(201), `PATCH` and `DELETE /spaces/:id/folders/:folderId` (deleting a folder
first sets its documents' `folder_id` to `NULL` in the same transaction, so
they land in the space's root). A name is trimmed, 1–100 code points, no
control characters or malformed UTF-16 (`spaceNameValidationSchema`); names
need not be unique. A space or folder the caller does not own, a folder named
under another space and a malformed id are one 404 (`Space not found` /
`Folder not found`). Limits: 100 spaces per owner (counted under
`pg_advisory_xact_lock(hashtextextended('spaces:<ownerId>', 0))`), 100 folders
and 2000 documents per space (counted under the space row `FOR UPDATE`); a
refusal is 409 `{ code, message }` with `SpaceErrorCode` (`space-limit`,
`folder-limit`, `member-limit`, `document-limit`,
`space-not-empty`, `document-in-trash`) and nothing written. The document limit
is one constant, `SpaceRule.DOCUMENTS_MAX`, confirmed at 2000 by ticket 03's
`bench:spaces`. `POST /documents/move { ids, spaceId, folderId }` (owner only,
body at most 4 KiB, ids by the bulk rules, `spaceId` a UUID or `null` to take
documents out of every space, `folderId` a UUID or `null`/absent for the
space's root and only with a `spaceId`; else 422 `Invalid move request`) is
all or nothing in one transaction and answers 204. Order of refusals: 422/413;
then any 404 — the target space or folder is looked up only among the caller's
own spaces, so someone else's space, a missing one and a folder of another
space are 404 and never 409, then a document the caller may not read; then
403 for a document the caller is only a member of; then 409
`document-in-trash`; then 409 `document-limit` (counting the documents that
are not already in the target). Every space the move touches, the
target and the spaces the documents leave, is locked `FOR UPDATE` in id order
before the documents (the ADR's lock order; a document that changed space
between the unlocked read that chose the spaces and its lock restarts the
move, three attempts); a repeat writes no row; neither
`updated_at` nor `version` changes, and restore of a history version does not
bring the place back. `GET /documents` takes `space` and `folder` (UUIDs,
`folder` only with `space`, else 422) beside the other filters, as the list's
baseline, not a filter: they match the documents of that place, and both
`total` and `unfilteredTotal` stay inside that place (`unfilteredTotal` is the
place's documents without `edited`, `title` and `q`; an empty space is 0 and
0). A space the caller neither owns nor is a member of, a missing one, a
folder not of that space or a folder of another space is 404 `Space not found` / `Folder not found` before
anything is read, with or without `q`. Every
list item and `GET /documents/:id` carry `space: { id, name, folder: { id,
name } | null } | null`, the place of a space's owner or member and `null` for
everyone else (a user who is only a member of the document);
the response schemas read a missing key as `null`. `DocumentService.move`
lives with the other document changes and reaches the spaces through
`SpaceRepository`; `SpaceError` and `toSpaceHttpError` (404, 403 or 409 with a
`code`) come from the spaces barrel.

Space access and the recompute of roles (ADR-0020, decisions 1 and 4; ticket
spaces/03; `backend/src/packages/spaces/`, `shared/src/packages/spaces/`;
migration `0016`). A space's members get its documents through
`document_members`, so every reader of access (documents, history, comments,
rooms, tickets) stays as it was. A row now has two sources, `direct_role`
(the document's link or the owner's change, ADR-0008) and `space_role` (the
membership of the document's space), and `role` stays the effective one:
`editor` if either is, else `viewer`. The database holds it: checks on both
sources, "at least one source" (`document_members_has_source`) and
`document_members_role_valid_sources` (`role` is the higher of the two; named
to sort after `document_members_role_valid`, which PostgreSQL checks first, so
a role outside the two roles is still refused by that one). The migration
copies `role` into `direct_role`; a writer that sets only `role` now fails.
Document routes change only `direct_role`: `PATCH /documents/:id/members/:userId`
sets it (and makes a direct role for a member of the space only), a join by
the document's link takes the higher direct role, and `DELETE` clears it —
a member of the space keeps the row with the space's role and the connections
get `onRoleChanged`, not a removal. Tables `space_members` `(space_id,
user_id)`, `role`, `created_at`, index `user_id`) and `space_share_links`
(`space_id` primary key, unique `token` from the token package, stored as
is, `role`). The owner's routes (404 with no access, 403 for a member, `{ role
}` bodies at most 1 KiB, `z.strictObject`): `GET /spaces/:id/sharing` (`{ link,
members: [{ userId, email, role, joinedAt }] }`, the only place a member's
email is read), `PUT /spaces/:id/share-link`, `POST …/share-link/regenerate`
(404 with no link), `DELETE …/share-link` (204), `PATCH` and `DELETE
/spaces/:id/members/:userId` (204 also for a user who is no member).
`POST /space-links/:token/join` → `{ spaceId, access }` (a token not of the
43-character base64url shape is 404 with no query; the owner writes nothing
and is told `owner`; a link never lowers a role; a join with the role already
held writes nothing); the page `/space-invite/[token]` and its `Sec-Fetch-Site`
rule are described in "Space access in the interface" below. 50 members (`SpaceRule.MEMBERS_MAX`), counted under the
space row `FOR UPDATE`; a refusal is 409 `member-limit`. `GET /spaces` now
also lists the spaces the user is a member of, each space with `access`
(`owner` or the member's role) and `owner: { fullName }`, never the members
or an email.

One recompute (`SpaceAccessRepository.recompute`, `SpaceAccessService`)
writes the space role of the covered documents with set statements, not a
loop: a join, a role change or a removal covers the documents of the space
for one user (locked first, `FOR KEY SHARE` in id order, in a statement of its
own so the next ones read what the writers of `last_history_sequence` have
committed); a move between spaces covers the documents that changed space
(held `FOR UPDATE` by the move). Rows of the covered documents are read
`FOR UPDATE` in key order for the old roles, then `INSERT … SELECT … ON
CONFLICT DO UPDATE` sets `space_role` (a new row takes `history_floor =
last_history_sequence + 1`, an existing row keeps its floor), then a row with
no direct role and no membership is deleted and one with a direct role keeps
it; the pairs whose effective role changed are returned. After the commit
`SpaceAccessService.announce` calls the room registry (the listener is set by
the collaboration barrel, as document-sharing's): no role left is
`onMemberRemoved` (4403), another role or a new row is `onRoleChanged` (4000
where a connection had another role), the same role calls nobody, the owner
is never called, a throwing listener is logged with `toSafeLogEntry`. `FOR
KEY SHARE`, not `FOR UPDATE`, because the room's ordinary write must not wait
(the reason of `document-comment.repository.ts`'s no lock): only the first
write of an opened room (`ensureBaseline`, `FOR UPDATE`) waits for a running
recompute. Trash and archive change no row: a member does not see a document
in Trash (`trashed_at is null`), and it comes back with Restore. For the
listed ids the recompute filters `document_members` by id directly:
through `documents` the planner read all of the table once the statistics
knew its size. Space in the lists: `space` is filled for the owner and for a
member of the space; the filter `?space=` takes the owner or a member.

Cost, measured by `pnpm --filter @driftless/backend bench:spaces` (ticket
spaces/03, test database, 2000 documents, 50 members; the script tags its
users and deletes only them; the ticket's result holds the output): the 50th
member's join writes 2000 rows in 49 ms (median, p95 58), the removal takes 18
ms; a move of 50 documents with 49 members writes 2450 rows, in 64 ms and out
17 ms; the room's ordinary write is 0.6 ms alone and 0.7 ms (p95 1.7) while a
join or removal runs; the first write of an opened room waits for the
recompute, 32 ms median against 1.3 ms; 1950 `onRoleChanged` calls on the
registry take 4 ms; `GET /documents?space=` 10 ms for the owner, 39 ms for a
member (page of 24). So `SpaceRule.DOCUMENTS_MAX` stays 2000 and the
recompute is not split into batches.

Notifications storage and API (ADR-0021; ticket notifications/02;
`backend/src/packages/notifications/`, `shared/src/packages/notifications/`;
migration `0017`). Tables `notifications` (ids only: `user_id`, `type` from
`NotificationType` (`mention`, `comment-reply`, `document-access`,
`space-access`, `document-restored`), `document_id`, `space_id`, `actor_id`
(`SET NULL`), `thread_id`, `comment_id`, `role`, `count`, `created_at`,
`last_at`, `read_at`; one `check` fixes which ids a type carries; no comment
text, title, name or email) and `notification_preferences` (`(user_id, type)`,
`in_app`; no row means on). Routes under `/notifications`, behind
`sessionPlugin`: `GET /?before=&pageSize=` (`{ items, nextCursor,
unreadCount }`, `last_at desc, id desc`, opaque `(last_at, id)` cursor,
`pageSize` 1-50, default 20, the count in the same read-only REPEATABLE READ
transaction), `GET /unread-count`, `POST /:id/read` (204; read stays read, a
repeat writes nothing), `POST /read-all` (204, every unread row of the
caller, hidden ones too), `GET` and `PUT /preferences` (all five types in
order; `PUT` takes 1-5 distinct types). **Access is checked again at every
read**: the list and the count are one query that keeps a row only while its
document exists, is not in Trash (the owner's too) and the caller owns it or
has a `document_members` row, or the caller owns or is a member of its space;
`title`, `name` and `actor { id, fullName }` are read there. A hidden row
lives until the purger and returns with its access. A foreign, missing,
hidden or malformed id is 404 `Notification not found`; a bad query or body
422, a body over 4 KiB 413, in that order before the limiter (429 with
`Retry-After`: reads 60 a minute and 1 s, read / read-all / `PUT`
preferences 30 and 2 s, per user in this process by `RateLimiter`
(`backend/src/libs/packages/rate-limiter/`) on `TokenBucket`; `GET /preferences` has none) and before the 404. There is no
409 and no `code`. Producers (ticket 03) call `NotificationService.record` /
`recordMany({ draft, userIds })` after their own commit: one transaction takes
the users' `pg_advisory_xact_lock(hashtextextended('notifications:<userId>',
0))` in ascending key order (so overlapping multi-recipient writes cannot
deadlock), skips users who turned the type off, inserts with `INSERT ... ON
CONFLICT` (an unread reply of the same thread merges: `count + 1`, `last_at`,
`actor_id`; a mention for the same comment and person is left as it is), and
evicts what is over 500 per user, read rows first, oldest first. It answers
the user ids the draft reached and does not check access: that is the
producer's. `NotificationPurger` (`libs/packages/notification-purger/`, the
`DocumentTrashPurger` chain: hourly, unref'd timers, batches of 100 by
`FOR UPDATE SKIP LOCKED`, started and stopped in `src/index.ts` under
`Symbol.for("driftless.notificationPurger")`) deletes read rows 30 days after
`read_at` and unread ones 90 days after `last_at`. Its tests run under an
advisory lock (key 5005003) like the Trash purger's.

Notification producers (ADR-0021, decisions 2-4; ticket notifications/03;
`backend/src/packages/notifications/libs/packages/notification-producer/`).
Four after-commit listeners, each a narrow interface in the producing package
with its own setter, wired in the `notifications` barrel; `document-sharing`,
`spaces`, `document-comments` and `document-versions` never import
`notifications`. The services call them through `notifyDetached`
(`backend/src/libs/helpers/`): **not awaited**, a synchronous throw or a
rejection is logged with `toSafeLogEntry` and changes no answer, so a reply,
a join or a restore never waits for the notification writes.
`NotificationProducer` answers at once and writes in a task of its own;
`notificationProducer.settled()` (barrel) waits for the tasks still running,
which is how tests wait (a write not finished when the process exits is lost,
ADR-0021, decision 2). Services built directly in a test are wired to nothing
and write no notification. `IDocumentAccessGrantListener.onDocumentAccessGranted`
(`document-sharing`, `setAccessGrantListener`): `join` and `updateMember` call it
only for a first access (`previousRole === null`) or a viewer made an editor;
`previousRole` is the **effective** role (`document_members.role`) read in the
same statement (`RETURNING old.role`; `join` also returns the owner through
`(select owner_id from locked_document)`), so a direct `editor` role over a
space `editor` role, a lowering, a repeat, `deleteMember` and the owner's own
join notify no one. `ISpaceAccessGrantListener.onSpaceAccessGranted`
(`spaces`, `SpaceService.setAccessGrantListener`): once per `join` or role
change, by the same rule, with `previousRole` from `findMemberRole` in the
transaction; the 10 documents of the space make one `space-access` and no
`document-access` (`SpaceAccessService.announce` and `IDocumentAccessListener`
are unchanged). `IDocumentCommentWriteListener.onCommentWritten`
(`document-comments`, `setWriteListener`; `IDocumentCommentListener` stays the
room registry's): called beside `announce` for a new thread, a new reply and an
edit, never for a repeated request; `insertComment` returns the comment's id;
`addedMentionIds` is the comments service's own count (the users a write
mentioned for the first time, "Mentions in comments" above). A `mention`
(ticket notifications/04) goes to each of them who is not the author (a
mention of oneself is allowed and silent), may read the document now
(`NotificationRepository.findReadableUserIds`: not in Trash, owner or member,
checked again by the producer, since access can change after the comment was
checked) and has the type on; one row per comment and person
(`unique (user_id, comment_id) where type = 'mention'`, so a repeated event
adds nothing), kind `thread`, `reply` or `edit` alike, and an edit's only for
the newly added, never revoked when a later edit drops the mention.
`recordMany` answers the users the `mention` reached (a row made, or already
there; not those who turned it off); only a `reply` makes `comment-reply`:
the authors of the thread's other comments who may read the document now (not
Trash, owner or member), never the reply's author, never an owner who did not
write in the thread, and **minus exactly the users the mention write reported
as told** for that comment (its own run: if it fails nobody counts as told and
the replies go to everyone): a mentioned thread author with `mention` on gets one row, with
`mention` off (and `comment-reply` on) gets the `comment-reply`. `IDocumentRestoreListener.onDocumentRestored`
(`document-versions`, `setRestoreListener`): called after
`restoreCoordinator.exclusive` returns and only when the commit callback of
`room.replace` committed with `replaced: true` (a stored retry of an operation
and `already-current` do not), to the members whose effective role is `editor`
except the actor, in one `recordMany`; a viewer and the owner get nothing.
Preferences apply as in `recordMany`: a type turned off makes no row.

Notification centre (ADR-0021, decision 1; ticket notifications/05;
`frontend/src/libs/components/notifications-bell/`,
`frontend/src/packages/notifications/`,
`frontend/src/app/api/notifications/unread-count/route.ts`). `AppSidebar`'s
footer holds `NotificationsBell` beside the user menu, keyed by the user, on
every screen with the sidebar (the Documents screen, the editor, a draft). The
bell's name carries the count, "Notifications, N unread" (plain "Notifications"
until the first read); the badge is hidden at 0 and reads `99+` past 99. **The
count is polled through a route handler, not a server action** (Next runs a
client's server actions one at a time, so a slow poll would hold up the user's
own action): `getUnreadCountResponse` (`packages/notifications/api/`) asks
`GET /notifications/unread-count` with `requestApiWithSessionOrUnauthorized`
and answers `{ unreadCount }` (checked with the shared schema, `Cache-Control:
no-store`), its own 401 `{ status: "unauthorized" }` with no redirect (a
`fetch` would follow one silently and return the sign-in page's HTML), a 429 as
it is with the backend's `Retry-After` (`requestApi`'s error carries
`retryAfterSeconds` for a whole-number header), and a 502 for anything else.
`createUnreadCountPoller` (plain TypeScript, `libs/helpers/`) reads at once on
mount and then every 30 s while the tab is visible (a hidden tab has no timer),
at `visibilitychange` to visible and `focus`, when the popover opens and when
`requestNotificationRefresh()` is called, never closer than 5 s to the previous
read: requests inside the gap make one read taken when it is over. A failed or
lost read, and a 429, are skipped silently (a 429 until its `Retry-After`, 5 s
without one) and the shown count stays; a 401 stops the poll and calls
`router.push("/session-expired?next=<current path and query>")`; `stop` bumps a
generation so an answer still out when the page, the user or the bell goes away
applies nothing. Sign out, here or in another tab (`listenForLocalCopyChanges`'
`onSignedOut`, ADR-0014 decision 7), stops the poll and removes the bell. The
editor's `NotificationsCommentRefresh` (inside `DocumentSaveProvider`) turns
every room comment notice and sync, through `subscribeToComments`, into
`requestNotificationRefresh()` (`libs/packages/notification-refresh/`, a small
module-level listener set, no transport of its own). The popover
(`Popover`, `role="dialog"` named by its heading) mounts its panel only while
open, so each opening reads the list (`notificationsListAction`, pages of the
server's size, "Load older"), and a closed popover holds nothing; its
answers carry the same epoch rule as the comments panel, so one that returns
after the popover closed changes nothing, and its `unreadCount` replaces the
bell's and supersedes a poll still out. Rows are links to `/documents/<id>` or
`/?space=<id>` (ids only; no comment text exists) with the sentences "Ada
mentioned you" (a gone actor is "Someone"), "New reply from Ada" / "3 new
replies from Ada", "You were given access (Can edit)", "You joined <space>" and
"<doc> was restored", a second line (the title, the role, "Restored by Ada")
and `getRelativeTimeLabel`; a row whose answer has no document or space name is
not drawn. Unread rows have a dot and a hidden "Unread: ". **What shows comes
only from the server's answers**: a click on an unread row sends
`notificationReadAction`, reads the first page again and only then calls
`router.push` (a navigation dispatched beside the list read stayed pending in
the browser: Next queues an action and a navigation, so the target opens after
the answers), whatever the answers were; a read row opens at once; a click with
a modifier is left to the browser and only marks the row. "Mark all as read"
(`notificationsReadAllAction`) is `aria-disabled` at 0 unread; one write at a
time; the list read after a write is what the user sees, announced in a
persistent polite `role="status"` line ("Notification marked as read", "All
notifications marked as read"); a refusal is a `role="alert"` line. Loading,
empty ("No notifications yet") and error with "Try again" are drawn, all in one
body height (`h-[min(400px,calc(100dvh-9rem))]`, the list scrolling inside it,
the footer always drawn), so the popover, which opens upwards from the bell,
never grows when the list arrives; loading is skeleton rows shaped like
notifications (shadcn `Skeleton`, `aria-hidden`) with a `role="status"`
"Loading notifications…" for screen readers, and the settings view loads
the same way at the same height. The gear
switches the panel to "Notification settings" (`useNotificationPreferences`:
`GET /notifications/preferences`, a `Switch` "In app" per type, one change at a
time with every switch `aria-disabled` meanwhile, `PUT` with that one type, the
switches redrawn only from the answer, a refusal shown and the switch left as it
was); the heading takes focus when the view changes, and Escape closes the
popover with focus back on the bell. The server actions (`notificationsListAction`,
`notificationReadAction`, `notificationsReadAllAction`,
`notificationPreferencesGetAction`, `notificationPreferencesUpdateAction`) go
through `requestNotifications`, which checks the id as a UUID, the answer with
the shared schemas and maps 404, 413/422, 429 to `NotificationsFailure`
(`not-found`, `invalid`, `rate-limited`; `error`, `unreachable`); a 401
redirects to `/session-expired`.

Attachments storage and API (ADR-0022; ticket attachments/02;
`backend/src/packages/document-attachments/`, `shared/src/packages/attachments/`;
migration `0019`). The backend side; the node in the text is "Attachment nodes", the Next bridge
"The Next bridge for attachments" and the sweeper, with the purge of files,
"Attachments lifecycle", all below. Table `document_attachments`
(`document_id` cascades, `uploader_id` `ON DELETE SET NULL`, `name`,
`content_type`, `kind` `image` / `file` by a check, `size_bytes`, `sha256`,
`width` / `height` nullable, `storage_key` unique, `created_at`; index
`(document_id, created_at)`). The bytes live on the disk of this process,
under `ATTACHMENTS_DIR` (`config.attachments.dir`; not set: `backend/.data/attachments`,
git-ignored; the test preload points it at a temp directory removed after the
run), behind `IAttachmentStorage` (`write`, `read`, `delete`, `exists`,
`list`), whose one implementation is `LocalDiskAttachmentStorage`
(`backend/src/libs/packages/attachment-storage/` since ticket account/07, which
uses a second one for avatars, "Own avatar" below): the key is
checked against the UUID pattern before any disk call, the path is
`<dir>/ab/cd/<uuid>` and never holds a name, a type or a header, `write` reads
the stream into `<dir>/tmp/<uuid>` counting bytes and hashing on the fly (past
`maxBytes` it cuts the stream off and removes the file) and returns a staged
object whose `commit()` renames it to the key and whose `discard()` drops it.
The epic assumes **one backend process and one disk** (ADR-0022, decision 1).
Routes under `/documents/:id/attachments`, behind `sessionPlugin`: `GET /`
(`{ items }`, any role), `POST /` (raw body; the name in `X-Attachment-Name`,
UTF-8, percent-encoded; **`Content-Length` is required**: without it 411
`{ message }`, a body shorter or longer than the header, or a malformed header,
400 and nothing written; 201 `{ id, kind, name, size, contentType, width,
height }`), `POST /copy { sourceAttachmentId }` (201; a new file and a new row,
the source must be readable by the caller or it is 404), `GET /:attachmentId`
(the stream: `Content-Type` from the list of pictures else
`application/octet-stream`, `Content-Disposition` `inline` for a picture and
`attachment` for anything else, always `filename*=UTF-8''…`,
`X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none';
sandbox`, `Cache-Control: private, no-cache`, `ETag` the quoted SHA-256, and
`If-None-Match` answers 304 only after the access check; no `Range`) and
`DELETE /:attachmentId` (owner only, 204, the row then the file). The
attachment is looked up only inside the document of the address (another
document's id is 404). Access is read in the request's transaction without
locking `documents`: not a member and Trash are 404 for everyone (the owner
too), a viewer reads and downloads but gets 403 on upload, copy and delete,
an editor uploads and copies, archive changes nothing. The type is found by the
first bytes only (`detectAttachmentType`: PNG, JPEG, GIF, WebP; SVG, HTML, PDF,
an empty file and the rest are `file` / `application/octet-stream`), the
pixel size by the file's header without decoding it (`readImageDimensions`, the
first 1 MiB is kept), the name is cleaned (`sanitizeAttachmentName`: NFC,
controls and bidi marks out, `/` and `\` become `_`, dots and spaces at the
edges out, 255 bytes). Limits (`AttachmentLimit`): file 25 MiB; picture 10 MiB
(a picture past it stops the upload at once), 40 megapixels and 16 384 px a
side; 100 attachments and 200 MiB per document; 2 GiB per document owner over
all their documents in any state; counted under
`pg_advisory_xact_lock(hashtextextended('attachments:<documentId>', 0))`, then
the owner's `attachments-owner:<ownerId>`, after the body is already in the
temporary file; the rename runs inside the transaction before the commit. The
order of refusals is access (404, 403), the write limiter (429, 30 a minute per
user by `TokenBucket`, `Retry-After: 2`, uploads, copies and deletes), 411, 413
by `Content-Length`, the name, the body, then 409, then the disk. A refusal
with a code answers `{ code, message }` (`AttachmentErrorCode`: 413
`file-too-large`, `image-too-large`; 422 `invalid-name`, `invalid-image`,
`image-dimensions`; 409 `document-limit`, `owner-quota`; 503
`storage-unavailable`) and removes the temporary file; 401, 403, 404, 411, 429
and 400 have no code. `Bun.serve`'s `maxRequestBodySize` is the file limit plus
1 MiB (the default was 128 MiB), so a file just over 25 MiB still gets the coded 413. Logs hold ids, sizes and codes, never a name or content. A crash between
the rename and the commit leaves a file with no row, which the sweeper
("Attachments lifecycle" below) collects.

Attachments lifecycle (ADR-0022, decision 6; ticket attachments/06;
`backend/src/packages/document-attachments/libs/packages/attachment-sweeper/`,
`getDocumentAttachmentIds` in `shared/src/packages/documents/libs/helpers/`;
no migration). `getDocumentAttachmentIds(content)` is the one function that
reads references: every `attachmentId` of the `image` and `file` nodes of any
JSON, each once, in document order, and nothing else (an `attachmentId` key in
a code block or another node counts for nothing). **Purge** deletes the files
of the documents it deletes: `DocumentService.purge` reads their `storage_key`s
(`findAttachmentStorageKeys`) in the purge's transaction, before the DELETE
takes the rows by cascade, and removes the files after the commit; the hourly
`DocumentTrashPurger` does the same for each batch of `deleteTrashedBefore`
(`storageKeys`, filled after the batch commits, with the files of the documents its
DELETE really took, by id). Both go through
`deleteAttachmentFiles`: a failure is logged with `toSafeLogEntry` and never
changes the 204, and a file left behind is the sweeper's. Deleting a user
(the cascade over `owner_id`) deletes no file at once; pass 2 takes them.
`AttachmentSweeper` is `DocumentTrashPurger`'s twin (one run at once, then an
hour after each run ends, on an unref'd `setTimeout` chain, runs never overlap
in a process, kept under `Symbol.for("driftless.attachmentSweeper")` and
taken over on a `bun --hot` reload by `startAttachmentSweeper`, stopped on
SIGTERM and SIGINT by `shutDown` in `src/index.ts`; a failed run is logged and
tried again an hour later; a directory that does not exist yet, `tmp/` of a
fresh `ATTACHMENTS_DIR` included, is an empty listing, not a failure: Bun's
`opendir` reports it only when read, which the storage's listings treat as
ENOENT), and a run takes
`pg_try_advisory_xact_lock(hashtextextended('attachment-sweeper', 0))` in a
transaction of its own that holds no row, so a second process skips its run.
Three passes, each in steps that an error does not end (the error is logged and
the rest go on; `AttachmentSweepRule`: batch 100, interval 1 hour):

1. rows **older than 7 days** that the current `documents.content` and the
   `content` of **every stored version** (`document_versions`, which also holds
   what an unexpired restore reservation protects) and the `content` of the
   document's web publication snapshot (`document_publications`, ADR-0029,
   decision 4) do not name: in batches of
   documents that have such a row (by id), and per document one transaction
   takes the upload's `attachments:<documentId>` advisory lock, reads the
   content and the versions without locking `documents`, deletes the rows and
   returns their keys, and the files go after the commit (row first, so a file
   whose delete failed is only a file with no row). The seven days cover the lag
   of a live room's unwritten changes and Undo;
2. files from `IAttachmentStorage.list()` **older than 1 day** that have no row
   (a crash between the rename and the commit, a deleted user's documents, a
   failed delete), checked in batches by `storage_key`;
3. files of `<dir>/tmp` (`listTemporary` / `deleteTemporary`, names shaped like
   a key) **older than 1 day**.
   A run reads the content and the versions of a document without a lock on its
   row, so a room's write never waits for it. Tests (`attachment-sweeper.test.ts`)
   keep their files in a temporary directory of their own and run under advisory
   lock **5005004** on a session connection (a test that purges from Trash takes
   5005002 after it), because a run sweeps every old row of the shared
   `driftless_test`; the benchmark takes the same lock. Cost, measured by `pnpm
--filter @driftless/backend bench:document-attachments` (needs
   `TEST_DATABASE_URL` exported; its labelled user is deleted at the end): 5 000
   attachments (8 days old) in 500 documents, half named by their document, one
   document 955 KB whose room writes all the time. A whole run takes 3.97 s
   (2 500 rows and files of pass 1, 500 files of pass 2, 100 temporary files);
   the room's write is median 19.7 ms / p95 45.3 ms alone and median 18.4 ms / p95
   26.5 ms (max 93 ms) during the run, so the run holds up no write.

The Next bridge for attachments (ADR-0022, decision 2 and its spike; ticket
attachments/04; `frontend/src/packages/attachments/`,
`frontend/src/app/api/documents/[documentId]/attachments/`). The browser never
calls the backend, and a server action cuts a body at 2 MB
(`serverActions.bodySizeLimit`, **not raised**) and cannot answer with a file,
so the bytes go through two route handlers, not a server action and not a
signed URL (which would open the backend to the browser, put a signature into
logs and `Referer`, and need CORS). `POST /api/documents/<documentId>/attachments`
(`postAttachmentResponse`) streams `request.body` to the backend's upload with
`duplex: "half"`, copying only `Content-Length` and `X-Attachment-Name`: the
browser's `Cookie`, `Authorization` and every other header stay behind, and the
Bearer comes from the session package's `requestApiStreamWithSession` (the only
code that reads the cookie; it takes the `fetch` of `requestApiStream`, which
sets `credentials: "omit"`, since on a 401 undici would otherwise retry a
streamed body and fail with a network error that hides the 401). The backend
compares `Content-Length` with the bytes it counts, so a body cut on the way is
refused, not saved. `GET /api/documents/<documentId>/attachments/<attachmentId>`
(`getAttachmentResponse`) returns the backend's response body unread and only
`Content-Type`, `Content-Length`, `Content-Disposition`, `ETag`,
`Cache-Control`, `X-Content-Type-Options` and `Content-Security-Policy`
(unchanged, so `private, no-cache`); `If-None-Match` goes to the backend and a
304 comes back with no body (the backend's body is cancelled). Both ids are checked as UUIDs (404 with no backend
call). A refusal (400, 403, 404, 409, 411, 413, 422, 429, 503) keeps its status
and its small JSON `{ code?, message }`, a 429 its `Retry-After`; any other
backend answer is a 502 and a timeout a 504, both with a fixed message that
names no address; a client that leaves aborts the backend request through
`request.signal` (and a client that stops reading cancels the backend body).
No session, or a backend 401, is the handler's own 401 `{ status:
"unauthorized" }`, no redirect and the cookie kept (as the unread-count route).
**`proxy.ts`'s `matcher` excludes `api/documents/[^/]+/attachments(?:/|$)`** (anchored at the end of the segment): running the
proxy clones the body and silently cuts an upload at 10 MB (or buffers it all
with `proxyClientMaxBodySize`), so the handlers check the session themselves; a
test in `proxy.test.ts` holds that the two paths do not match and the pages do.
The tests run a real `node:http` server as the backend: 25 MiB reaches it whole
(SHA-256, and the producer never runs more than 12 MiB ahead of it), the headers
that must not leave and the ones that must, 304, 404, abort both ways. Browser
side, `uploadAttachment({ documentId, file, onProgress, signal })` is an
`XMLHttpRequest` (`fetch` has no upload progress) that sends the `File` itself
and the percent-encoded name, never rejects, and settles with `created` (the
answer checked with `attachmentValidationSchema`), `aborted` or `error` with a
reason (`AttachmentsFailure`: `unauthorized`, `forbidden`, `not-found`,
`rate-limited`, `refused` with the backend's `code`, `invalid`, `unreachable`,
`error`; `getAttachmentFailure` is shared with the actions). The small calls
are server actions through `requestAttachments` (as `requestDocumentVersions`):
`attachmentsListAction`, `attachmentCopyAction`, `attachmentDeleteAction`.
`getAttachmentUrl` builds the browser's address of the upload and of a file.
The editor's insertion UI is "Inserting attachments" below (ticket 05).

Inserting attachments (ADR-0022, decisions 4 and 9; ticket attachments/05;
`frontend/src/_pages/document-editor/libs/`: `extensions/attachment-upload.extension.ts`,
`helpers/create-attachment-uploader.helper.ts`, `hooks/use-attachment-upload.hook.ts`,
`components/attachment-tools/`). **A node enters the document only from the
server's `created` answer.** Until then the uploader (and nobody else) sees a
local placeholder: a widget decoration kept in the `AttachmentUpload` plugin's
state, a name, a `<progress>` and "Cancel", never a node of the Y.Doc, so no
co-author, local copy or history point ever holds a block without its file. The
placeholder follows the text through edits: a local one maps it with
`tr.mapping`, a change from the Y.Doc (y-tiptap replaces the whole document in
one step) moves it by the difference of the two documents (`getChangeMap`,
shared with the comment anchors); the node goes in with `replaceWith` at that
position, removing the placeholder and selecting the new block in the same
transaction (focus goes there unless the user moved it elsewhere). If the
position is gone or cannot hold the block it is added at the end and the
polite line says so. Progress is written into the placeholder's DOM, not
dispatched. The "Image" and "File" entries are `DOCUMENT_INSERT_ITEMS` entries
(`pickAttachment`: the command only asks `getAttachmentUploadStorage(editor)`,
a types-and-accessor helper, so the constants barrel loads no extension or
`"use client"` module): they apply only where the page has an uploader
(`AttachmentUpload` is added with the other editing extensions, so a viewer's
editor has neither entries nor handlers) and not in the title, a table cell, a
callout, a checklist item or a code block (`isAttachmentAllowed`);
`editor.can()` runs the command with no `dispatch`, which never opens the
picker. A file dropped on the text or pasted goes to the same uploader
(`handleDrop` ignores a block moved inside the text; `handlePaste` takes the
clipboard's files unless it also holds an HTML `<table>`, since a spreadsheet
range brings a picture of itself): images (by the first bytes, on the server;
the picker's `accept` is the list of picture types) become `image`, everything
else `file`, a pasted `<img src>` is never read. The block goes after the
top-level block that holds the caret, or replaces the empty paragraph "/image"
leaves (`getAttachmentInsertPosition`); several files upload one at a time in
order (a waiting placeholder says "Waiting…", the later ones go after the
earlier block, in front of the editor's trailing empty paragraph). A picture's
`alt` starts as the file name without its extension.
`createAttachmentUploader` is plain TypeScript (the hook only wires it to React
state; `upload` and `copy` are injected, so tests need no network): **nothing
is queued** (ADR-0014): a draft before its first edit says "Save the document
first: make a change, then add the file.", a page whose connection is "offline"
says "Uploading isn't available without a connection.", a read-only editor
"You can only view this document."; an empty file, one over 25 MB, or a picture
over 10 MB is refused before any byte is sent; the server's refusals are text
by `code` (`getAttachmentMessage`: 413 `file-too-large` / `image-too-large`,
409 `document-limit` / `owner-quota`, 422 `invalid-image` / `image-dimensions`
/ `invalid-name`, 503 `storage-unavailable`) or by reason ("No connection",
429, 403, 404), never the backend's own message, prefixed with the file's name;
a 401 goes to `/session-expired?next=`. A refusal removes the placeholder and
leaves the document as it was. `AttachmentTools` (in the workspace column of an
editable editor) draws a persistent polite `role="status"` line ("Uploading
photo.png, 50%." at each quarter, "photo.png added.", "Upload of … canceled.")
and a persistent `role="alert"` area with the refusal and "Dismiss". The new
document's page passes `documentId` once the first edit created it
(`setAttachmentDocumentId` tells the image and file nodes, which read the option
when drawn), the stored page's workspace passes the offline reason and whether
the user is the owner.
**A node pasted or dropped from another document** (`handleSlice`): image and
file nodes whose `attachmentId` the document does not hold are copied first
(`attachmentCopyAction`, one request per id, a placeholder "Copying…" at the
position), then the slice is inserted with the new ids; a copy that fails (or a
draft, or offline) puts a paragraph with the file's name (the picture's alt)
instead and says so; ids the document already holds are left to ProseMirror
(a copy inside the document shares the file). A block cut in this document and
pasted back is not copied: the uploader remembers the ids a `cut` took out
(`cutIds`, read by a capturing listener before ProseMirror deletes the
selection), so the paste moves the block and shares its file. `destroy` removes
the placeholders of pastes still copying (a server action cannot be aborted) and
drops their answers.
**Deleting.** Backspace and Delete on a selected block (a node selection) only
take it out of the text; the file stays until the sweeper. `AttachmentNodeBar`,
over the selected block of an editable editor, holds for a picture an "Alt text"
field (described by "Describe the picture for people who can't see it."; saved
on blur or Enter as one change of the node) and, for the owner,
"Delete attachment" behind an `AlertDialog` (deleted from the server for good,
every use shows "File unavailable"): `attachmentDeleteAction` first, the block
leaves the text only after its answer, a refusal stays in the dialog.
**"Save as a copy"** (`buildDocumentCopy`) replaces every `image` and `file`
with a paragraph holding the file's name (the picture's alt text, else "Image" /
"File"), since the copy is built from the local record before the document
exists and access to the source may be gone; the status that offers the button
says "Images and files aren't copied, only their names."

Export serializers (ADR-0025; ticket export-import/02;
`shared/src/packages/documents/libs/helpers/content-to-markdown/`,
`content-to-html/`, `create-export-attachment-collector/`,
`get-export-file-name/`, `clean-file-name/`). Plain TypeScript with no DOM,
so the backend can call them (the editor's extensions live in the frontend);
the route and the editor's menu are "Exporting one document" below, the set is
ticket 04. `contentToMarkdown(content,
{ attachments })` and `contentToHtml(content, { attachments })` answer
`{ text, assets, report }`: `attachments` is the document's map `attachmentId →
{ name, isAvailable }`, `assets` the files to write into `assets/` (`{
attachmentId, path: "assets/<id>-<name>" }`, each once; empty with no
attachments, so ticket 03 returns one file) and `report` one line per
unavailable attachment, `File unavailable: <name> (<id>)`, for
`export-report.txt`. An attachment the map lacks or marks unavailable is the
text `File unavailable: <name>`, never a link. Links to assets escape only
what breaks a URL (`%`, `#`, `?`, whitespace, brackets, quotes). Both walk the
schema with an exhaustive `switch` over the node and the mark types, so a new
node or mark without a branch is a `tsc` error. **Markdown** is GFM: the tree is
our own mdast and `mdast-util-to-markdown` 2.2.3 with `mdast-util-gfm` 3.1.0
writes it and escapes the text; a callout is a GitHub alert (`> [!NOTE]` for
`info`, `> [!WARNING]` for `warning`, written as a raw `html` node so the
marker is not escaped); a table's first row is its header, a cell's paragraphs
and line breaks are `<br>`, a merged cell is followed by empty cells so the
columns stay in place; a link `getLinkHref` refuses is plain text; whitespace
stays outside `**`/`_`/`~~`. **HTML** is a whole document in the markup of the
extensions' `renderHTML` (`aside[data-type=callout]`, `mark[data-color]`,
`colgroup`, `div[data-type=image|file]`, the task list as the editor draws it),
with an inline `<style>` and `<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'">`;
no script, text escaped, links through `getLinkHref`; the editor reads it back
to the same JSON (the attachment nodes' ids are replaced by the import), held
by `document-export.roundtrip.test.ts` in the frontend. **What a Markdown
export loses** (spec, decision 7): underline, highlight colour, text
alignment, the numbering type (`a`, `i`; the start number stays), the merging
and widths of table cells; HTML loses none of them. **Names**: `cleanFileName`
(shared) is the one cleaning of a name that is shown or written as a file name
(NFC, controls and bidi marks out, `/` and `\` become `_`, edge dots and
spaces out, a byte limit); the backend's `sanitizeAttachmentName` decodes the
header and calls it. `getExportFileName(title)` adds `<>:"|?*` to what becomes
`_`, a reserved Windows name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`,
`LPT1`-`LPT9`, with any extension) gets a `_` in front, 120 bytes at most,
`Untitled` when nothing is left; `allocateExportName({ taken, title, extension
})` numbers repeats in one folder, without case: `Plan`, `Plan (2)`, `Plan
(3)`. Tests: `shared/.../document-export.test.ts`, the frontend round trip, and
`backend/src/packages/documents/document-export.test.ts` (the functions import
and run under Bun).

Exporting one document (ADR-0025, decisions 3, 6-9, 12 and 16; ticket
export-import/03; `backend/src/packages/document-export/`, no migration).
`GET /documents/:id/export?format=markdown|html` (`DocumentsApiPath.$ID_EXPORT`,
`DocumentExportFormat`, behind `sessionPlugin`; the query is a
`z.strictObject`, anything else is 422 `{ message: "Invalid export query" }`)
is open to every reader, a viewer too: `DocumentExportService.exportDocument`
reads the document through `DocumentService.find`, so access, the 404 of a
stranger, a missing or a malformed id and the unwritten changes of an open
room are the editor's own. A document in Trash is 404 for a member and 409
`{ code: "document-in-trash", message }` for the owner
(`DocumentExportInTrashError`); the order of refusals is 401, 403 (Next), 422,
404, 409, 429. A document with no attachment and no report line is one
`<name>.md` / `<name>.html` (`Content-Type` of the format); one whose content
names an attachment is a zip (`fflate`, `createExportZipStream`: the
document file, `assets/<id>-<name>` stored without compression, read from
`IAttachmentStorage` as streams, and `export-report.txt` when a file is
gone from the disk: the text says "File unavailable: <name>", the report has
the line). The name is `getExportFileName(title)`, and
`Content-Disposition: attachment; filename*=UTF-8''…`, `X-Content-Type-Options:
nosniff` and `Cache-Control: private, no-store` always come with it
(`getContentDisposition` moved to `backend/src/libs/helpers/`, the attachments
use it from there). Asset names also lose the characters Windows refuses
(`: ? * " < > |`, `WINDOWS_FORBIDDEN`). 60 exports a minute per user
(`ExportLimit.DOCUMENT_PER_MINUTE`, `RateLimiter`), then 429 `{ message }` with
`Retry-After`; **`preflight=1`** runs every check and answers 204 with no
body, spending nothing (`RateLimiter.peek`, `TokenBucket.peek`), so the menu
can show the reason of a refusal. Logs hold ids, sizes and codes, never a
title, a name or a text. **The bridge**: `GET /api/documents/<id>/export`
(`frontend/src/packages/documents/api/document-export-bridge.ts`, on
`file-bridge`, whose success now also covers 204) answers its own 401 with no
redirect when there is no session (`hasSession`, session package), then 403
`{ message }` unless `Sec-Fetch-Site` is `same-origin` or `none` (no header
too), then 404 for a non-UUID id; the backend's 404, 409, 422 and 429 pass
with status and `{ code?, message }` (429 with its `Retry-After`), anything
else is 502; only `Content-Type`, `Content-Length`, `Content-Disposition`,
`Cache-Control`, `X-Content-Type-Options` and `Content-Security-Policy` go
back, and the body is streamed. The proxy matcher is unchanged (a GET with no
body passes through it; `proxy.test.ts` holds that the path is not excluded
by mistake). **The editor's menu**: "More options" (`DocumentOptionsMenu`)
opens for every role on a stored document and has an "Export" group,
before Archive for the owner (Move to…, Export, Archive, Move to Trash) and
alone for an editor and a viewer; it stays inert on a draft before its first
edit and is not drawn in Trash or offline. "Markdown (.md)" and "HTML (.html)"
(`DOCUMENT_EXPORT_OPTIONS`, each with its one-line loss hint of ADR-0025,
decision 12, as `aria-describedby`) call `startDocumentExport`, which asks the
route with `preflight=1` first and on 204 clicks a hidden `<a download>`
to the same address without it; a refusal is its message in a `role="alert"`
line inside the menu, which stays open, and the next opening forgets it.
"PDF (print)" is a link to the print page in a new tab. **The print page**
`/documents/[id]/print` (`AppRoute.DOCUMENT_PRINT`, signed-in; `_pages/document-print/`)
reads the document as the editor's page does (`getDocument`: 404 `notFound()`
for a stranger or a member's document in Trash; the owner's document in Trash
gets a message page), draws `StaticDocumentContent` with
`getDocumentExtensions("", { attachmentSource, isImageEager: true })` (no editor, no
sidebar, no top bar; pictures are not `loading="lazy"`), and `PrintDocument`
calls `window.print()` once every picture has loaded or failed
(`waitForImages`, at most 15 s) and keeps a "Print" button that is not itself
printed. `@media print` in `globals.css` sets the page margin, never cuts a
table row, a picture or a file card between two pages, keeps a heading with
the block after it and wraps long code lines. The HTML export's CSP
(`img-src 'self' data:`, ticket 02) was checked in Chromium: the unzipped
file opened from `file://` draws the picture of `assets/` (ticket
export-import/03 result), so it needed no change; other browsers were not
tried. Tests: `document-export.test.ts` (backend, real `driftless_test`, a
temporary `ATTACHMENTS_DIR`, a frozen limiter clock), `document-export-bridge.test.ts`
(a real `node:http` backend), `document-print.test.tsx`,
`start-document-export.helper.test.ts` and the menu tests of
`document-editor.test.tsx`.

Exporting a set of documents (ADR-0025, decisions 6-10; ticket
export-import/04; `backend/src/packages/document-export/`, no migration).
**The backend needs Bun 1.4.0 or newer** for the set export: older Bun has no
streaming backpressure and does not cancel a stream when the client drops
(`engines.bun` `>=1.4.0` in `backend/package.json`, which pnpm does not
enforce; the real guard is `EXPORT_MIN_BUN_VERSION` and
`isBunVersionSupported`, and the full `pnpm test` was run under Bun 1.4.4).
`DocumentExportService` takes `bunVersion` (default `Bun.version`) and its
set methods (`exportSet`, `preflightSet`) throw
`DocumentExportUnavailableError` as their first statement, which the controller
answers as 503 `{ code: "export-unavailable", message }`; the one document
export does not depend on it; one `console.warn` at construction on an old Bun.
`GET /documents/export?scope=selection|space|account&format=markdown|html
&ids=&space=&preflight=` (`DocumentsApiPath.EXPORT`, behind `sessionPlugin`, a
`z.discriminatedUnion("scope", …)` of `z.strictObject`s: `ids` 1-50 lowercase
UUIDs joined by commas, `space` only with `scope=space`, any other or repeated
key 422 `{ message: "Invalid export query" }`) answers one streamed zip.
**Route order**: `documentExportController` is the first controller of the
documents mount in `server-application.ts`, so `/documents/export` is not read
as `GET /documents/:id`. **Composition**: `selection` is flat in the zip root
and takes any document the caller reads (one id the caller cannot read is 404
for the whole request, then an own document in Trash 409 `document-in-trash`);
`space` is the documents of a space the caller owns or belongs to, the
folders as directories, Trash excluded (404 for another's or a missing
space, as `GET /documents?space=`); `account` is all the caller's own
documents in any state, in `<Space>/<Folder>/`, `<Space>/`, the root,
`Archive/` and `Trash/` (those two names are reserved in the root), and no
document the caller is only a member of. Names are `allocateExportName`'s
(`Plan`, `Plan (2)`), never from the request; the archive is
`driftless-selection-<UTC date>.zip`, `<space name>.zip` or
`driftless-documents-<UTC date>.zip`. **Reading**: documents come in batches of
`ExportLimit.BATCH_SIZE` = 20 with no row lock (the room's write never waits),
the content is `DocumentService.findLive` (the open room's unwritten changes
too), each document goes through the ticket 02 serializers and its attachments
are read from `IAttachmentStorage` as streams, stored without compression; a
file gone from the disk is "File unavailable: <name>" in the text and a line in
the one `export-report.txt`, which comes last and only when it has lines. A
document is written whole or not at all: fflate writes no zip64, so the writer
stays under `ZIP_ENTRIES_MAX` = 65 000 entries (one is kept for the report) and
`ZIP_BYTES_MAX` = 4000 MiB, estimated before a document's bundle (text,
1 KiB per entry, attachments' sizes); what does not fit becomes "Not included
(the archive limit of 4 GB or 65,000 files was reached): <path>" lines in the
report (1000 at most, then "and N more") and the zip still closes with a valid
directory (`unzip -t`). **Limits and the order of refusals** (decision 7): 401,
403 (Next), 422, 503 `export-unavailable`, 404, 409 `document-in-trash`, 409
`export-in-progress` / 503 `export-busy`, 429 last. 10 set exports an hour per
user (`ExportLimit.SET_PER_HOUR`, `RateLimiter`, `Retry-After` 360) spent
after the counter is taken, so a 409 or a 404 costs no token. **The
in-progress counter** is a `ConcurrencyLimiter`
(`backend/src/libs/packages/concurrency-limiter/`: `canAcquire`, `tryAcquire`,
an idempotent `release`; a token bucket cannot give a token back at the end of
a stream): 1 per user (409 `export-in-progress`) and 4 per process (503
`export-busy` with a constant `Retry-After: 30`), taken before the first byte
and released once at the end of the stream, on a mid-stream error, when the
client cancels and when the request aborts (`createExportZipStream`'s
`onClose`). `preflight=1` runs every step above, takes no place and no token and
answers 204. The handler lifts Bun's idle timeout for its own request
(`server.timeout(request, 0)` through `context.env`, not for a preflight); on
Bun 1.4.4 the slow-client test (`python3` raw socket, 11.5 s of silence, 24 MiB
file) passes with and without it for this async-pull route, so the lift is
implemented as the ADR prescribes but its effect was not observed. **The bridge**
`GET /api/documents/export` (`getDocumentsExportResponse`, on `file-bridge`
with the Sec-Fetch-Site rule and its own 401 of `GET /api/documents/<id>/export`;
409, 429 and 503 pass with `{ code, message }` and `Retry-After`; an abort
cancels the backend request). **Entry points** (`ExportDocumentsDialog`,
`frontend/src/libs/components/export-documents-dialog/`: Markdown or HTML with
the loss hints, a note about the archive limit, "Download" asks the route with
`preflight=1` through `startExportDownload` and only then clicks a hidden
`<a download>`, `aria-disabled` while checking, a refusal's reason in a
`role="alert"`): the selection bar's "Export…" (every tab but Trash, the
selected own rows), the space's "…" menu in the sidebar (the owner's) and
`SpaceExportButton` in the header of a space's screen (owner and member),
`/settings`' "Export all documents" (`ExportSection`, `scope=account`) and
"Download your documents first" in the account deletion dialog (the deletion
stays immediate). `pnpm --filter @driftless/backend bench:document-export`
(`TEST_DATABASE_URL` exported, an `ATTACHMENTS_DIR` of its own made and removed
by the script, a labelled user deleted at the end) exports one account of 2000
documents (5 spaces of 2 folders, some archived and in Trash, 500 with a
64 KiB file) through the real route: first byte 47 ms, whole 991 ms, 31.9 MiB
and 2500 entries (`unzip -t` exit 0), process RSS 80 MiB before and 110 MiB at
the peak, and the room's write median 0.5 ms (p95 0.8) alone against 0.9 ms
(p95 3.0, max 5.2) during the export, so it does not wait for it. Tests:
`document-export-set.test.ts` (backend, real `driftless_test`), the set
cases of `document-export-bridge.test.ts`, `export-documents-dialog.test.tsx`,
`get-documents-export-url.helper.test.ts` and the entry-point cases of
`documents.test.tsx`, `spaces-nav.test.tsx`, `account-settings.test.tsx` and
`delete-account-section.test.tsx`.

Import parsing (ADR-0025, decisions 2, 5, 12 and 14; ticket export-import/05;
`frontend/src/_pages/documents/libs/import-document/`, no migration, no request;
the dialog is "Importing text" below). `parseImportFile({ fileName, text, assets?,
baseDirectory?, limits? })` turns the text of one `.md`, `.markdown`, `.html`
or `.htm` file (by the name's extension) into an `ImportResult`: `{ status:
"ok", state, title, document, attachments, report }` or `{ status: "refused",
reason, message, report }`. **It is loaded only with `import()`** by the import
dialog (nothing in `/` or `/documents/[id]` imports it; the dependencies
`mdast-util-from-markdown` 2.1.0, `mdast-util-gfm` 3.1.0,
`micromark-extension-gfm` 3.0.0, `mdast-util-to-hast` 13.2.2 and
`hast-util-to-html` 9.0.7 are pinned exactly in `frontend/package.json`;
`pnpm-workspace.yaml` lists `hast-util-to-html@9.0.7` in
`minimumReleaseAgeExclude`). The chain: Markdown → mdast (GFM) → hast → HTML
text (`markdownToHtml`: `allowDangerousHtml` off, so raw HTML is never read;
the `html` nodes are counted) → `DOMParser` (nothing runs, nothing loads) →
**the DOM pass** (`prepareImportDom`) → the editor's own parse rules over that
DOM (`htmlToJson`: ProseMirror's `DOMParser` on `getSchema(getDocumentExtensions(""))`,
what `generateJSON` does, since `@tiptap/html` is not a dependency) → the
assembly (`buildImportedDocument`, after `buildDocumentCopy`). **The DOM pass**
exists because the editor's rules do not read `<img>`, a GFM checkbox or an
alert: scripts, styles and media elements are removed; each
`div[data-attachment-id]` of Driftless's own export becomes a placeholder
(bytes found in `assets` by the path of its `<img>`/`<a>` or by an
`assets/<attachmentId>-…` name) or the paragraph "Image not imported: <name>" /
"File not imported: <name>"; each `<img>` is a placeholder with an entry (a
`data:` PNG, JPEG, GIF or WebP with its decoded bytes; a relative path with the
bytes from `assets` or none), a link through `getLinkHref` (an `http:` /
`https:` / `//` address: never requested, `Image`/`fetch` are never called) or
"Image not imported" (an unsupported scheme, other data types such as SVG, an
empty `src`); a block is never inside a paragraph, so a stub takes the place of
a paragraph that held only the picture and follows it otherwise; `h4`-`h6` →
`h3`; a leading checkbox in an `li` → `ul[data-type=taskList]` /
`li[data-type=taskItem][data-checked]`; a `blockquote` whose first line is
`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]` (→ `info`) or `[!WARNING]`, `[!CAUTION]`
(→ `warning`), any case, becomes `aside[data-type=callout]` with the marker
cut (an empty one gets an empty paragraph); an `a` keeps only an address with a
scheme that `getLinkHref` accepts, otherwise its text stays and the link is
counted (a relative link has no page to point at). **The assembly**:
`repairDocumentContent`, `documentContentValidationSchema`,
`sanitizeDocumentContent`, then the file's title: the text starts with a
non-empty heading (the title), else a level-1 heading with the file name
without its extension is put first (only the first block counts: a heading
further down would be the stored title but not the editor's first line); the
placeholders are filled with their final text and their place recorded; a new
`Y.Doc` from the JSON (`documentContentToYXmlFragment`), `checkYjsDocument`,
`documentCreateValidationSchema`. **Over 1 MiB of JSON
(`CONTENT_MAX_BYTES`) or 1.5 MiB of base64 state (`STATE_MAX_LENGTH`) the whole
file is refused** with "This file is too large for one document" and nothing is
cut or returned; any other failure of the schema or the checks is "This file
can't be imported as a document". **Placeholders**: each `ImportAttachment`
(`kind`, `name`, `alt`, `bytes` or null, `contentType`, `path`) holds
`placeholder`, the `Y.XmlElement` of its paragraph in the result's
`Y.XmlFragment`, found by position in the final JSON (ticket 08 finds it by
identity, not text), and the paragraph reads "Image not imported: <name>" from
the start (decision 5: if the replacement never happens, it is still true). No
`attachmentId` of the file ever reaches the new document. The caller owns
`document` and destroys it. **The report** (`ImportReport`: counts and `lines`,
a line only for an event that happened): "N heading(s) became level 3", "N web
image(s) became links", "N image(s) not imported" and "N file(s) not imported"
(including entries with no bytes), "N HTML fragment(s) weren't imported" (Markdown
only), "N link(s) with an unsupported address became text", "N unsupported
block(s) became paragraphs" (`details`, `dl`, `figure`, `form`, `fieldset`,
media). Tests: `import-document.test.ts` (jsdom).

Importing text (ADR-0025, decisions 5, 11, 12 and 15; ticket
export-import/06; `frontend/src/_pages/documents/libs/components/import-documents-dialog/`
and `import-documents-button/`, no new route, no migration). "Import…" is in
the header of "All documents" (`tab` `all`) and of the screen of the user's
**own** space or folder; a member of someone else's space has none, and Archive
and Trash have none. The offline list draws it `aria-disabled` with `title`
"Not available offline", as Search and Filter. The dialog takes up to 20 files
(`.md`, `.markdown`, `.html`, `.htm`; `.docx` and `.zip`, "Importing DOCX and zip" below): more
than 20 are refused before any is read, a file over 5 MiB or of another
extension is "not created" without being read, and the rest go on. Files go
**one at a time, in the order chosen**: `import()` of `parseImportFile` (the
only loader: nothing else imports the parser), then `documentCreateAction({
state, draftId }, userId)` with a `draftId` of its own per file, kept in a map
by `File` for the dialog's life, so "Try again" after a lost answer (`error` or
`not-sent`) sends the same one and makes at most one document. The importer
puts every picture and file the text names, bytes or not, in the document as
the text "Image not imported: <name>" / "File not imported: <name>", and
uploads those that have bytes afterwards ("Import attachments" below, ticket
08); the summary counts the ones that stay text (`getImportReport` over the
parser's counts plus the attachments with bytes that were not placed). On the
screen of an own space or
folder each created document is moved there with `documentsMoveAction`; a
refused move (409 `document-limit`, …) leaves it in "All documents" and the
file's line says so. A line per file in the summary: "created", "created with
changes: 3 headings became level 3; 2 web images became links; 1 image not
imported" (a count only for an event that happened, singular and plural) or
"not created: <reason>" (too large for one document, the backend's 422, no
connection, another user's session); lines are `role="status"`, refusals
`role="alert"`. A refused file never stops the next; `session-changed` ends
the run and the files left are "not created" (the ones made stay, no retry
button: Reload). While a run is out the dialog does not close (Escape, outside
click, Cancel and the close button are ignored) and the start button is
`aria-disabled`; at the end `router.refresh()` shows the new documents. There
is no local copy (ADR-0014) for an import: a file that is not created stays
with the user. Tests: `import-documents-dialog.test.tsx` (real parser, fake
actions), the header cases of `documents.test.tsx`, `offline-documents.test.tsx`.

Importing DOCX and zip (ADR-0025, decisions 5, 11, 14 and 15; ticket
export-import/07; `import-document/parse-docx-file.ts`,
`libs/helpers/read-zip-catalogue.helper.ts`, `read-import-archive.helper.ts`,
`get-docx-losses.helper.ts`, `libs/constants/import-limit.constant.ts`; no
migration). The dialog also takes `.docx` and `.zip`. **DOCX**:
`parseDocxFile({ bytes, fileName })` judges the DOCX as a zip first (the
catalogue rules below), then repacks it (`repackBounded`: every part is
unpacked by fflate, whose output buffer is the size the catalogue declares, so
a liar's stream is cut there, and written back stored with level 0; mammoth's
jszip inflates by the real stream and would otherwise unpack a DOCX that
declares 1 kB and holds 300 MiB; a cut part is broken XML and the file is
refused, a cut picture is lost), then `mammoth` 1.13.0 turns the bounded bytes into HTML with the
pictures as `data:` addresses, and that HTML goes through `parseImportFile` as
a `.html` file: the DOM pass of ticket 05 puts each picture's bytes in the list
and the text says "Image not imported: <name>" until the pictures are uploaded
("Import attachments" below). `mammoth` is loaded with `import("mammoth")` inside `parseDocxFile`, which
the dialog itself reaches only through `import()`, so it sits in a lazy chunk
(379 572 bytes) that no page's first load names (`pnpm --filter
@driftless/frontend build`, `diagnostics/route-bundle-stats.json`;
`import-docx.test.ts` holds that one source file names it, by `import()`). The
browser build reads `{ arrayBuffer }`, the Node one (tests) `{ buffer }`, so
both are passed where Node's `Buffer` exists. What a DOCX has that the import
does not keep is told in the file's "created with changes" line, only for what
the file really holds (`getDocxLosses`, a few XML parts read through fflate):
"fonts and text colors weren't imported" (`w:rFonts`, a `w:color` that is not
auto or black), "headers and footers weren't imported" (a header or footer part
with text), "reviewer comments weren't imported" (`word/comments.xml` with a
comment) and "tracked changes weren't kept (inserted text stayed, deleted text
is gone)" (`w:ins`, `w:del`). **Zip**: `readImportArchive(bytes)` reads it with
`fflate` 0.8.3 `unzipSync` **in two passes** (decision 15; no streaming
`Unzip`): the first has a `filter` that always returns false and so unpacks
nothing, it hands over the catalogue (name, `size`, `originalSize`, method),
which is judged before one byte is unpacked; the second has a `filter` that
names only the chosen entries, and fflate never unpacks more than an entry
declares, so a liar cuts its own entry short. **Refused whole** (the file is
"not created" with the reason, nothing is made): bytes fflate cannot read, a
method other than stored or deflate and any unpacking error ("This archive
can't be read"); a path with `..`, a leading `/`, a drive letter, a backslash
or a NUL ("This archive has an unsafe path", checked on every entry, before
any document); more than 500 entries; declared sizes over 250 MiB in all, a
ratio of unpacked to packed over 100 (also for a single entry over 1 MiB); an
entry over its size limit (a `.md`/`.html` 5 MiB, a picture
`AttachmentLimit.IMAGE_MAX_BYTES`, any other file under `assets/`
`FILE_MAX_BYTES`); no Markdown or HTML file at all. A `.docx` over 25 MiB and a
`.zip` over 200 MiB are refused before they are read. Directories, `__MACOSX/`
and `.DS_Store` are skipped silently. fflate gives no entry attributes, so a
symbolic link is an ordinary file whose text is its target path: nothing is
dereferenced and nothing is written to a disk (`import-archive.test.ts` holds
it). Zip64 is read by fflate when an archive has it; import needs none.
**Documents**: one for each `.md`, `.markdown`, `.html` and `.htm` at any depth
(`foo.md` and `foo.html` are two), none for the folders (the documents land by
decision 11), a `.docx` inside is not read; pictures and files under `assets/`
are found by their normalized path, relative to the Markdown file's directory
(a result outside the archive's root is "not found", "Image not imported"), and
an export of Driftless's own (`div[data-attachment-id]`) gets its bytes from
`assets/` of the same zip, the old `attachmentId` never reaching the new
document. Other files are counted in one line of the summary, "N files in the
archive were skipped". **The run**: a zip's documents are rows "<zip> › <path>";
one run holds at most `ImportLimit.DOCUMENTS_MAX` = 100 documents, the chosen
files and the archives' files together, and an archive that would pass it is
refused whole ("This archive holds N documents; up to 100 can be imported at a
time"); each document has its own `draftId` (keyed by file and path), so
"Try again" repeats only the failed ones. Tests: `import-archive.test.ts`,
`import-docx.test.ts` (a DOCX built in memory,
`libs/test-helpers/build-docx.helper.ts`), the zip and DOCX cases of
`import-documents-dialog.test.tsx`.

Import attachments (ADR-0025, decision 5; ticket export-import/08;
`frontend/src/_pages/documents/libs/import-attachments/`, no migration, no
backend route: ADR-0022's limits and refusals work as they are). The dialog
reaches the module only through `import()`. **Limits before any write**:
`getAttachmentLimitRefusal` counts the entries with bytes; more than
`AttachmentLimit.PER_DOCUMENT_COUNT` = 100 or `PER_DOCUMENT_BYTES` = 200 MiB
is "not created: …" before `POST /documents` (the Y.Doc is destroyed, the
create action is not called). **The text from creation**: the new document
holds "Image not imported: <name>" / "File not imported: <name>" paragraphs
(never "Importing…": a cut replacement would leave it a lie); the dialog shows
the progress ("<file>: Uploading pictures and files: 2 of 5", then "Placing
the uploaded files in the document") in a `role="status"` line, not the
document. **Upload** (`uploadImportAttachments`): after the create succeeded,
one file at a time through `uploadAttachment` (the bridge), the name the file
had, the type found by the server; a picture or file over the editor's limits
is refused before sending (`getFileRefusal`); a 429 is waited out (the answer's
`Retry-After`, carried now as `retryAfterSeconds` of `UploadAttachmentResult`,
else 2 s, at most a minute) and the same file sent again, 8 times at most;
refusals are worded as the editor's uploader (`getAttachmentMessage`), per
file, and the run goes on, except where the same answer would come for each
(409 `owner-quota`, a gone session or access): the files left are not sent and
take that text. A 200 from `POST /documents` (a repeat of a lost answer: the
document was made from another Y.Doc) uploads nothing. **Replacement**
(`attachImportedFiles`, `placeImportAttachments`): the new document's own
Y.Doc gets a ticket (`collaborationTicketAfterLeavingAction`, which never
redirects), connects to its room outside any editor page and, once synced,
replaces in one transaction each placeholder `Y.XmlElement` found **by
identity** (its parent and its index by reference, not by text; one deleted
meanwhile is skipped) with an `image` (`attachmentId`, `alt`: the picture's
alt, else the file name without its extension, 200 code points) or `file`
(`attachmentId`, `name`, `size`) element, by editing the `Y.XmlFragment`
without ProseMirror; only the id, name and size of the upload's answer reach
the document, never an id the file carried. A node goes where an image may
(the root, a quote, a list item that is not its first child); a placeholder in
a table cell, a callout or a first list-item line stays text. The connection
is `deliverDocumentChanges` (`document-editor/libs/helpers/`): the plain
TypeScript part of `sendAfterLeaving`, which the provider now calls too
(`getTicket`, `onSynced`, `onSaved`, `onEnd`; closes on the ack, on a final
status, on a role change or after 30 s, and says how it ended); its
`knownClientIds` holds the Y.Doc's client id, so a room rebuilt from the JSON
stops it. **A failed replacement** (a cut connection, 4411 `generation-changed`,
4403, 4404, 4410, no ack in 30 s) leaves the placeholders and the text of the
document untouched; the file's line says "The pictures were uploaded but
couldn't be placed: open the document and add them again (<reason>; names)"
and the sweeper collects the unreferenced files after 7 days (ADR-0022,
decision 6). **The summary** adds "N images uploaded" / "N files uploaded"
(only the placed ones), "<name> wasn't uploaded: <reason>" for each refused
file and "<name> was uploaded but couldn't be placed: <reason>" for a
placeholder that was deleted or cannot hold a node; "N images not imported"
counts the ones that stay text. The move into the own space of ticket 06 runs
after the replacement, also after a failed one. Tests:
`import-attachments.test.ts` (a fake upload and an in-memory room on
y-protocols, `FakeCollaborationRoom`; the round trip of an HTML export with a
picture and a file to an import with new ids),
`deliver-document-changes.helper.test.ts`, the cases of
`import-documents-dialog.test.tsx`, and `sendAfterLeaving`'s own in
`document-editor.test.tsx`.

Mail (ADR-0024, decisions 1-3; ticket account/02;
`backend/src/libs/packages/mailer/`). The backend can send plain-text mail
through `IMailer` (`send(message)`; `MailMessage` is `{ kind, to, subject,
text }`, `kind` one of `MAIL_KINDS`: `password-reset`, `password-changed`,
`email-changed`, `account-deleted`, and since ADR-0026 `google-linked`,
`google-unlinked` and `password-setup`: "Google sign-in on the backend" and
"Google in the account settings" below). Callers send after their own commit through
`notifyDetached`, so an answer never waits for the mail and a failure is logged
with `toSafeLogEntry`, which keeps no address or link; a mail is lost if the
process dies (no outbox, no retry). `selectMailer` picks one implementation once
in the barrel: `InMemoryMailer` (`sent`, `findByKind`, `clear`) under `bun test`
whatever `backend/.env` says (the preload also clears `SMTP_HOST` and
`SMTP_PORT`), `NoSendMailer` without `SMTP_HOST` (logs the kind of the mail
only, never the address, subject or text), `SmtpMailer` on `nodemailer` 10.6.0
otherwise. Environment (Zod, a bad value stops the start): `SMTP_HOST`,
`SMTP_PORT` (default 1025), `MAIL_FROM` (`a@b.c` or `Name <a@b.c>`; default
`Driftless <no-reply@driftless.local>`), read as `config.mail`. `docker compose
up -d` also starts Mailpit (`axllent/mailpit`, SMTP 1025, inbox
http://localhost:8025, API `/api/v1/messages`); `backend/.env.example` points
`SMTP_HOST` at it. The texts of the first four mails are tickets 03-06's; those of `google-linked`, `google-unlinked` and `password-setup` are ADR-0026's, decision 4.

Password reset and the sign-in limits (ADR-0024, decisions 1, 3-8; ticket
account/03; `backend/src/packages/password-reset/`, migration `0020`). Table
`password_reset_tokens` (`id`, `user_id` cascade, `token_hash` unique,
`expires_at`, `created_at`): a token is `Token.generate()` (32 bytes,
base64url), only its SHA-256 is stored, it lives one hour
(`PASSWORD_RESET_TOKEN_LIFETIME_MS`) and works once. Two routes of the `auth`
controller take no session, bodies `z.strictObject` up to 4 KiB (413 before
the read, 422 off the schema): `POST /auth/password-reset/request { email }`
always answers 202 `{ message: "If an account exists for this address, we
sent a link" }` (`AuthMessage.PASSWORD_RESET_REQUESTED`); for an unknown
address `PasswordResetService.request` does the same lookup and makes a token
and its hash, but writes and sends nothing; for a known one it deletes the
user's earlier tokens, inserts the new one in one transaction and, after the
commit, sends the `password-reset` mail through `notifyDetached` with the link
`FRONTEND_ORIGIN/reset-password#token=<token>` (the token only in the fragment:
no server log, no `Referer`). `POST /auth/password-reset/confirm { token,
password }` (password by the sign-up rules, `userNewPasswordValidationSchema`,
shared with sign-up) answers 204; an unknown, expired and used token are one 400
`{ code: "invalid-token", message }` (`PasswordResetErrorCode`). It checks the
token with one read before argon2id hashes the password, then in one
transaction deletes the token (`consume`: `DELETE … WHERE token_hash AND
expires_at > now RETURNING user_id`, so a token taken twice at once works once),
sets the hash (`UserRepository.updatePasswordHash`), deletes the user's other
tokens and every session (`SessionService.revokeAllOfUser`: `DELETE …
RETURNING token_hash`); after the commit `announceRevoked` calls
`onSessionRevoked` for each hash (the room registry closes their connections
with 4401; a throwing listener is logged and the rest are still told) and the
`password-changed` mail goes to the account's address. Nobody is signed in.
Mails are plain text and never name the person. **Rate limits**
(`RateLimiter` and `ProcessRateLimiter`, `backend/src/libs/packages/rate-limiter/`,
moved from `notifications` and given a window: `{ limit, windowMs, now }`, a
bucket per key refilled evenly, `retryAfterSeconds` = window / limit; the
process one writes one `console.warn` a window, a fixed text, when it is
empty; `RateLimitedError` → 429 `{ message: "Too many attempts. Try again
later." }` with `Retry-After`): reset request 10 an hour per client address
(429, `Retry-After: 360`), 3 an hour per normalized email and 1000 an hour per
process (both answer the same 202 and write and send nothing, so the earlier
link keeps working; the process one is spent only by a mail that would go
out); reset confirm 10 a minute per client address (429, `Retry-After: 6`)
and 600 a minute per process (a warning, never a refusal); sign-in 20 per 15
minutes per client address (`Retry-After: 45`), 10 per 15 minutes per
normalized email (`Retry-After: 90`), checked after the 422 and before the
password, and 3000 an hour per process (a warning only); the 401 of a wrong
password is unchanged. Limits live in `PasswordResetLimit` and `SignInLimit`;
the services take `limits` and `now` for tests. **The client address**: the
backend sees only the Next server, so the sign-in, sign-up and reset actions
send `X-Driftless-Client-Address` (the first address of the request's
`X-Forwarded-For`, which Next sets from the socket when no proxy did) and
`X-Driftless-User-Agent` (at most 512 characters; the new session keeps it,
"Account settings" below) through `getForwardedClientHeaders` (`frontend/src/packages/users/libs/helpers/`,
`AuthForwardedHeader` in shared). The backend reads the address with
`getClientAddress`: trimmed, lower-cased, printable ASCII up to 64
characters, else `unknown`, one shared bucket. The address is a key in
memory only, never stored or logged, and anyone can forge it while no trusted
proxy in front of Next sets `X-Forwarded-For` (an accepted limit of ADR-0024,
decision 7). **Pages**: `/forgot-password` (`AppRoute.FORGOT_PASSWORD`,
signed-out in `APP_ROUTE_ACCESS`; `ForgotPasswordForm`) sends
`userPasswordResetRequestAction` and shows the one sentence ("… It works for an
hour.") whatever the address; a 429 or a failure stays in the form with the
address kept. `/reset-password` (`AppRoute.RESET_PASSWORD`, open to everyone:
a link may be opened where someone is signed in) answers with
`Referrer-Policy: no-referrer` (`next.config.ts` `headers`, and
`metadata.referrer`); `ResetPasswordForm` renders "Checking the link…" on
the server and in the first browser render, reads `#token=` after mount
through `useSyncExternalStore` (a store per mounted form), takes the fragment
out of the address bar with `history.replaceState`, and sends the token only in
`userPasswordResetConfirmAction`'s body; no or a malformed token, or the
backend's `invalid-token`, shows "This link is invalid or has expired. Request
a new one." with a link to `/forgot-password`; success goes to
`/sign-in?status=password-changed`, where the page says "Password changed.
Sign in with the new password." (`SIGN_IN_STATUS_MESSAGES`). Both pages use
the sign-in aside.

Account settings: password and sessions (ADR-0024, decisions 3-8, 14, 15;
ticket account/04; `backend/src/packages/account/`,
`shared/src/packages/account/`, `frontend/src/_pages/settings/`; migration
`0021`). `sessions` gains `user_agent` (`text`, nullable, check
`char_length <= 512`) and `last_used_at` (`timestamptz`, nullable, no
default: rows from before the migration keep `NULL` in both). Sign-in and
sign-up store the forwarded `X-Driftless-User-Agent` in the new session
(`SessionService.create(userId, { executor, userAgent })`: trimmed, cut to 512
code points, empty or absent is `NULL`) and set `last_used_at = now()`. The
user agent is a hint the client writes, never proof; no IP is stored.
`sessionPlugin` now takes `authenticate(token) → { sessionId, user } | null`
and `touchSession(sessionId)`, puts `sessionId` on the context next to
`user` and `sessionToken`, and calls `touchSession` through `notifyDetached`
(never awaited): `SessionRepository.touch` is one conditional `UPDATE … SET
last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at <
now() - interval '5 minutes')`, so a burst of requests writes once. The new
`account` controller (`ApiPath.ACCOUNT`, `AccountApiPath`, every route behind
`sessionPlugin`, only the caller's own rows; order of refusals 401, 413/422,
429, then 403/404/409): `POST /account/password { currentPassword,
newPassword }` (`accountPasswordChangeValidationSchema`, `z.strictObject`, the
current password by length only, the new one by the sign-up rules; body at
most 4 KiB, 413 before the read; 422 `{ message: "Invalid password payload" }`)
answers 204; a wrong current password is **403** `{ code: "wrong-password",
message }` (`AccountErrorCode`), never 401, which the frontend reads as an
expired session. `AccountService.changePassword` verifies with argon2id,
hashes the new password before the transaction, then in one transaction sets
the hash, deletes the user's reset tokens
(`PasswordResetService.revokeAllOfUser`) and every session but the request's
(`SessionService.revokeOthersOfUser`: `DELETE … WHERE user_id AND id <> current
RETURNING token_hash, expires_at`, expired rows too); after the commit
`announceRevoked` tells the room registry each hash (4401) and the
`password-changed` mail ("… every other device that was signed in to it was
signed out.") goes through `notifyDetached`. `GET /account/sessions` → `{ items:
[{ id, userAgent, createdAt, lastUsedAt, isCurrent }] }`: unexpired sessions
only, the current one first, then by `coalesce(last_used_at, created_at)`
descending (`lastUsedAt` is never null); no token or hash is ever selected
for it. `DELETE /account/sessions/:sessionId` → 204 after the delete and
`onSessionRevoked`; another user's, an unknown, a malformed and an expired id
are one 404 `{ message: "Session not found" }`, the request's own session is 409
`{ code: "current-session", message }` (ordinary Sign out ends it). `POST
/account/sessions/revoke-others` → 200 `{ revoked }` (the unexpired ones it
ended). Limits (`AccountLimit`, `RateLimiter` per user, `now` injectable): the
password change 5 per 15 minutes (`Retry-After: 180`; wrong guesses count),
ending sessions 20 per 15 minutes (`Retry-After: 45`) in the `PROFILE` bucket
that the name and avatar of tickets 05 and 07 share; both DELETE and
revoke-others spend it; 429 `{ message: "Too many attempts. Try again
later." }`. **`/settings`** (`AppRoute.SETTINGS`, signed-in in
`APP_ROUTE_ACCESS`), reached from "Settings" in `UserMenu` (a link item above
"Make available offline"): `AppSidebar` with `SettingsNav` ("All documents",
"Settings" current) and the sections of `AccountSettings`. The server reads
the sessions (`accountSessionsListAction`) for the HTML; the "… ago" labels
count from the moment of the read, so hydration draws the same text.
"Password": current and new password (`PasswordInput`), "Change password";
one request at a time (`aria-disabled`, a second submit ignored), success
clears the fields, says "Password changed. Your other sessions were signed
out." in a polite status line and reads the sessions again; a refusal (wrong
password, 429, unreachable) is a `role="alert"` with the typed text kept.
"Sessions": each session's device from `getSessionDevice` (a small reading of
the user agent, no library: "Chrome on macOS", "Safari on iOS", …; unreadable
is "Unknown device"), "Signed in … · Last used …" and "This device" for the
current one, whose row has no button; "Sign out" per other session and "Sign
out of all other sessions" behind an `AlertDialog`. One request at a time; the
list on screen is only the server's answer, read again after every change
(the newest read wins); a gone session says "That session had already ended."
in an alert; focus lost with a removed row goes to the "Sessions" heading. The
server actions (`accountPasswordChangeAction`, `accountSessionsListAction`,
`accountSessionRevokeAction`, `accountSessionsRevokeOthersAction`,
`frontend/src/packages/users/`) go through `requestAccount`, which checks ids
as UUIDs, bodies and answers with the shared schemas (an item with any extra
key, a hash say, is refused), maps 403 `wrong-password`, 404, 409
`current-session`, 413/422, 429 and a call that never reached the backend to
`AccountFailure`, and redirects a 401 to `/session-expired?next=/settings`.
**Limit of other devices** (ADR-0024, decision 14): ending a session on
another device does not erase that device's local copies (ADR-0014) or offline
snapshots (ADR-0023) at once; its first request answered 401
(`/session-expired`, then the marker check on the sign-in form) or the end of
its `session-expires` cookie erases the snapshots; its local copies stay, as
for any expired session (only Sign out deletes them).
The Google identity, "Set a password" and the 409 `password-required` of an account with no password are "Google in the account settings" below.

Account settings: name and email (ADR-0024, decisions 3-5, 7, 8, 14, 15;
ticket account/05; no migration). Two more routes of the `account`
controller, bodies `z.strictObject` at most 4 KiB (413 before the read):
`PATCH /account/profile { fullName }` (`accountProfileUpdateValidationSchema`:
the sign-up rule `userFullNameValidationSchema`, trimmed, 2-100 characters, no
control characters; else 422 `{ message: "Invalid profile payload" }`) and
`POST /account/email { email, password }` (`accountEmailChangeValidationSchema`:
the sign-up email rule and the password by length; else 422 `{ message:
"Invalid email payload" }`); both answer 200 `{ user: { id, email, fullName }
}` (`accountUserResponseValidationSchema`, never the hash). The name spends the
`PROFILE` bucket (20 per 15 minutes, shared with ending sessions, `Retry-After:
45`) and is written by `UserRepository.updateFullName`. The email spends the
`PASSWORD` bucket (5 per 15 minutes, **shared with the password change** and
the deletion, "Account deletion" below; `Retry-After: 180`; wrong guesses count), then the
account's own address after `normalizeEmail` is 422 `{ code: "same-email",
message: "This is already the email of your account" }` (no write, no mail),
then a wrong password **403** `wrong-password`, then
`UserRepository.updateEmail` in one transaction with
`PasswordResetService.revokeAllOfUser` (the user's reset links stop working):
it locks the row (`FOR UPDATE`) for the previous address and updates; the
unique index `users_email_unique`, not a read beforehand, answers a taken
address (any case) as `UserEmailTakenError`, so of two accounts racing for one
address one gets 200 and the other **409** `{ message: "An account with this
email already exists" }` (sign-up's `UserValidationMessage.EMAIL_TAKEN`, no
`code`). **No session ends.** After the commit the `email-changed` mail
(`getEmailChangedMail`, `account/libs/helpers/`) goes through
`notifyDetached` to the **previous** address only: "The email of your
Driftless account was changed", the new address masked by `maskEmail`
(first code point of the local part, `***`, the domain: `a***@example.com`),
no name; nothing is sent to the new address (it is unconfirmed). A changed name
shows at once in every live read (the owner in `GET /documents` and `GET
/spaces`, a comment's author, a notification's actor:
`account-name-live-reads.test.ts`); copies keep the old one:
presence takes the name of the collaboration ticket (`context.get("user")`
when it is issued), so open rooms show the new name from the next
connection, and nothing is closed for it; an offline snapshot keeps
`owner.fullName` / `owner.email` until its next write. On `/settings` two
sections come before "Password": "Profile" ("Full name", prefilled, "Save
name"; checked with the shared rule, "Name saved.") and "Email" ("You sign in
with <email>.", "New email", "Current password", "Change email"; the
account's own address is refused at the field with no request; success:
"Email changed to <email>. A notice went to your previous address." and the
fields cleared; a taken address, a wrong password, 429 and unreachable are a
`role="alert"` with the text kept, focus on the field concerned). Both are one
request at a time and show only the server's answer, then `router.refresh()`
redraws the page, so `UserMenu` shows the new name and its `refreshLastUser`
effect (keyed by `userId` and `email`) writes the new email into
`meta.lastUser`. The actions `accountProfileUpdateAction` and
`accountEmailChangeAction` go through `requestAccount`, which maps a 409
without a code to `email-taken` and 422 `same-email` to `same-email`.

Account deletion (ADR-0024, decisions 3, 5, 7, 11, 12, 14; ticket account/06;
no migration). The owner's decision A: documents others use are deleted with
their owner's account, at once, with no cancel period. Two more routes of the
`account` controller: `GET /account/deletion-summary` → `{ documents,
sharedDocuments, people, spaces }` (`accountDeletionSummaryValidationSchema`;
`AccountRepository.findDeletionSummary`, one statement: the caller's own
documents in any state, archived and Trash included, those with at least one
`document_members` row, the other users who are members of those documents
or of the caller's spaces, each once, and the caller's spaces) and `POST
/account/delete { password, email }` (`accountDeleteValidationSchema`,
`z.strictObject`, the email by the sign-in rule, the password by length; a
`POST`, not a `DELETE` with a body; at most 4 KiB, 413 before the read; else
422 `{ message: "Invalid delete payload" }`) → 204. Order of refusals: 401,
413/422, the `PASSWORD` bucket (5 per 15 minutes, **shared with the password
and email changes**, `Retry-After: 180`), then a typed email that is not the
account's after `normalizeEmail` is 422 `{ code: "email-mismatch", message:
"This is not the email of your account" }`, then a wrong password **403**
`wrong-password`; nothing is written before. `AccountService.deleteAccount`
then, in one transaction, locks the caller's spaces and then documents `FOR
UPDATE` in id order (`AccountRepository.lockOwnedForDeletion`: a move's order,
spaces before documents, and a purge's, documents by id), reads their
attachment keys (`DocumentRepository.findAttachmentStorageKeys`), deletes
every session keeping the hashes (`SessionService.revokeAllOfUser`) and
deletes the `users` row (`UserRepository.delete`, `RETURNING email`); the
database takes the rest: by cascade the documents with their versions,
reservations, links, members, threads, comments and attachment rows, the
spaces with folders, links and members, the user's memberships, mentions,
notifications and preferences; `SET NULL` keeps the user's threads and
comments in others' documents with no author ("Deleted user"), and
`resolved_by`, `actor_id`, `checkpoint_creator_id`, `initiator_id`,
`uploader_id`. The transaction runs through `withDeadlockRetry`
(`backend/src/libs/helpers/`, three runs at most, only on SQLSTATE `40P01`;
ticket debt-cleanup/05): a notification write to the user takes the same rows
in another order and Postgres may cancel the deletion, which is then run
again (the password and email were checked before it; a run after another
deletion committed finds no row and ends as below). Of two deletions at the same moment, the one that read the
account before the other committed finds no row to delete and answers 204 with
nothing more; one that reads it after is **401** `{ message: "Authentication
required" }` with `WWW-Authenticate: Bearer` (`AccountGoneError`, as the
session plugin answers for the session that went with the account), never 403
`wrong-password`; the name, password and email changes answer an account gone
mid-request the same way, whether it went before the service read it or
between the password check and the write (ticket account/09). Either way one
mail. After the
commit, in this order:
`announceRevoked` closes the sessions' connections (4401);
`DocumentService.announceDeleted({ documentIds, storageKeys })` calls the new
`IDocumentLifecycleListener.onDocumentsDeleted`, whose room registry
implementation closes each open (or opening) room of those documents with
**4404** (`DOCUMENT_DELETED`) **without a write** (`close(entry, code, true)`,
unlike `onDocumentsTrashed`, which writes) and drops what an earlier closed
room kept, as `onDocumentsPurged` does, then deletes the files through
`deleteAttachmentFiles` (a file left behind is the sweeper's pass 2); the
`account-deleted` mail ("Your Driftless account was deleted", no name, to the
address the `DELETE` returned, `getAccountDeletedMail`) goes through
`notifyDetached`. A failure after the commit is logged and the answer is
still 204. A member's open editor of a deleted document gets 4404 (`deleted`, its
local copy offered as "Save as a copy"). Tests: `account-deletion.test.ts`
(refusals with nothing deleted, the shared bucket, the cascade and the
comment left with no author, the sessions told, the rooms told exactly the
deleted ids, the files gone from a temporary storage, the mail),
`collaboration.test.ts` ("an account deleted with its documents": the owner's
connection 4401, a member's 4404, no `saveCollaborationState` call, the row
gone) and `collaboration-room-registry.test.ts` (4404 and no write, a room
still opening too). **The browser** (decision 12): `/settings` ends with
"Delete account" (`DeleteAccountSection`, `_pages/settings/libs/components/`):
"Delete account…" opens an `AlertDialog` that reads the summary
(`accountDeletionSummaryAction`) and counts this browser's documents with
unsent changes (`countLocalCopiesOfUser`, at most 1.5 s; "Couldn't check this
browser for unsent changes" otherwise) and lists "Documents: N, M of them
shared", "People who lose access: N", "Spaces: N" and "Documents with unsent
changes in this browser: N"; "Delete account" stays `aria-disabled` until the
summary is read ("Couldn't load what will be deleted." with "Try again").
"Password" and "Your email" ("Type <email> to confirm."; another address is
refused at the field with no request). **Unlike Sign out, nothing in the
browser is erased before the server answers.** `accountDeleteAction(payload,
expectedUserId)` (`packages/users`) first asks `GET /auth/me` with the cookie
(a session of another user than the page's is `session-changed` and nothing is
sent; a failure there `not-sent`), then `POST /account/delete`: a 204 deletes
the `session` and `session-expires` cookies (`closeDeletedSession`, session
package) and answers `deleted`; 403, 422 and 429 are `refused`
(`wrong-password`, `email-mismatch`, `invalid`, `rate-limited`); any other
outcome (no answer, a 5xx, and a 401 of the delete itself, which is no
redirect: `requestApiWithSessionOrUnauthorized`) asks `GET /auth/me` again through
`requestApiWithSessionOrUnauthorized` (`checkAccountDeletion`): 401 or no cookie
is `deleted` (cookies deleted), 200 `refused` `not-deleted` ("Your account
wasn't deleted. Try again."), no answer `unknown` ("Couldn't tell whether the
account was deleted…" with "Check again", `accountDeletionStatusAction`). A
server action that itself never answers is checked the same way from the page.
Only `deleted` erases (`eraseDeletedAccountData`: `deleteLocalCopiesOfUser`,
which also tells the user's pages in every tab `signed-out`,
`eraseOfflineSession` and `deleteLastUser`, at once, each at most 1.5 s; a
failure is a toast, never a stay), then `router.replace("/sign-in?status=
account-deleted")`, where the page says "Your account was deleted, with its
documents and spaces." (`SignInStatus.ACCOUNT_DELETED`). While a call or the
erasing is out the dialog does not close. Other devices keep their copies until
their first 401 (decision 14).

Own avatar (ADR-0024, decision 9; ticket account/07; migration `0022`;
`backend/src/packages/user-avatars/`, the model and repository in
`backend/src/packages/users/`). Table `user_avatars` (`user_id` primary key,
cascade on the user, `storage_key` unique UUID, `content_type` by a check
`image/png` / `image/jpeg` / `image/webp`, `size_bytes`, `sha256`, `version`,
`updated_at`) and the sequence `user_avatar_version_seq`: every upload takes a
new `version` from it, so a version is never given twice, not even to the same
user after a removal (the picture's address carries it as `?v=`). The bytes are
a file in a **second `LocalDiskAttachmentStorage`** under
`<ATTACHMENTS_DIR>/avatars`. The attachment sweeper never sees that directory:
`list()` walks only two-hex-character subdirectories (a test in
`attachment-sweeper.test.ts` keeps a 30-day-old avatar file next to a swept
orphan). The storage, `IAttachmentStorage`, `AttachmentStorageError`,
`detectAttachmentType` and `readImageDimensions` moved from the attachments
package to `backend/src/libs/packages/attachment-storage/` for this. Routes, all
behind `sessionPlugin`: `PUT /account/avatar` (raw body; `Content-Length`
required, 411 without it, 400 for a malformed header or a body of another
length; 413 `avatar-too-large` past 512 KiB, by the header before any byte is
read; 422 `invalid-avatar` for anything but PNG, JPEG or WebP found by the first
bytes, or one whose header gives no size; 422 `avatar-dimensions` past 1024 px a
side; checked before the limiter, then the `PROFILE` bucket of the name and
session revocation, 20 per 15 minutes) → 200 `{ avatarVersion }`; the new file
is written and renamed into place inside a transaction under
`pg_advisory_xact_lock(hashtextextended('user-avatar:<userId>', 0))`, the old
file is deleted after the commit. `DELETE /account/avatar` → 204, the row then
the file, also with no avatar. `GET /users/:id/avatar` (`ApiPath.USERS`,
`UserApiPath.AVATAR`): who sees whose is "Other users' avatars" below; a
user the caller may not see, none, an unknown and a malformed id are one 404
`Avatar not found`; headers `Content-Type` from the row, `ETag` the quoted SHA-256 (`If-None-Match`
→ 304), `Cache-Control: private, no-cache`, `X-Content-Type-Options: nosniff`,
`Content-Security-Policy: default-src 'none'; sandbox`. `GET /auth/me` carries
`user.avatarVersion` (`number | null`, optional in the shared schema). Account
deletion takes the same advisory lock and reads the key in its transaction,
and deletes the file after the commit. Frontend: the bridge
`GET /api/users/<userId>/avatar?v=` (`getAvatarResponse`,
`packages/users/api/`) passes the backend's answer through the shared
`libs/packages/file-bridge/` (extracted from the attachments bridge, which uses
it too); `proxy.ts`'s matcher leaves out `api/users/[^/]+/avatar$`. `UserAvatar`
(`libs/components/user-avatar/`, on shadcn `Avatar`) draws
`getAvatarUrl(userId, version)` and falls back to the initials with no
avatar, no network or a failed load; `UserMenu` and the settings' Profile
section use it, the pages pass `avatarVersion` from `getCurrentUser()` through
`AppSidebar`. In the Profile section `AvatarField` ("Upload photo", "Remove
photo" only with an avatar): the browser crops the centre square to 256×256 and
encodes it again as WebP, or PNG where it has no WebP encoder (`cropAvatar`,
`_pages/settings/libs/helpers/`; a picture it cannot read is refused with no
request), and sends it through `accountAvatarUploadAction` (a server action,
the bytes as the body of the PUT through `requestApiStreamWithSession`); one
request at a time, "Photo updated." / "Photo removed." in a polite status line,
a refusal in an alert, then `router.refresh()` so the user menu draws it.
Offline there is no avatar (the service worker caches only code, ADR-0023).

Other users' avatars (ADR-0024, decisions 9 and 10; ticket account/08; no
migration). **Who sees whose**: the user, and whoever shares with them **now**
a document not in Trash (owner or member, both ways, two members too) or a
space (owner or member). `UserAvatarRepository.findVisible` reads the row and
the rule in one query on every `GET /users/:id/avatar` (six `exists`, each from
a user's index; about 1 ms for two users with 2 000 documents and 500
memberships each among 200 000 memberships), before the `If-None-Match`
check, so a 304 never answers someone who may not see the picture; anyone
else, an unknown id and a user with no avatar are the same 404 (a former
member, a document in Trash, a former co-author whose name stays in a comment:
initials). A member of a space has `document_members` rows for its documents
(the recompute), so the space branches only add a space with no document.
**The list**: every `GET /documents` item's `owner` is `{ id, email, fullName,
avatarVersion }` (`avatarVersion` a number or `null`, a left join of
`user_avatars` by the owner's id: the list page measured 9.4 ms against 10.5 ms
without it on 100 000 documents). **Presence**: the room's `user` is `{ id,
name, color, avatarVersion }`; `CollaborationService.issueTicket` reads the
version with the access (`userAvatarRepository.findVersion`), the grant and the
connection carry it (`ICollaborationConnection.avatarVersion`, optional, as
`generation`), and the room writes it over whatever a client sends, as the
name; a new avatar shows in presence from the next connection (ADR-0024,
decision 14). `COLLABORATION_PROTOCOL_VERSION` stays 2: presence is JSON and an
old client's `z.object` drops the key. **Deploy order** (decision 10 and its
«Уточнение 2026-11-18»): ticket 08 read the new keys as optional, ticket
account/09 requires them: `owner.id` (a string) and `owner.avatarVersion` in
`documentListResponseValidationSchema` and `avatarVersion` in
`collaborationUserValidationSchema` (a number or `null`, no default), so deploy
the backend and the frontend together. The offline list builds its rows with
`id: ""` and no version (no picture is asked for). **Frontend**: `Collaborator` has
`avatar: { userId, version } | null`, which `CollaboratorAvatars` draws with
`AvatarImage` over the initials (tiles, the table's "Owner", the Recent strip,
`SharedByLabel`; `DocumentListItemSharing.ownerAvatar` from the item's owner,
null when the id or the version is missing; the user's own rows from
`getCurrentUser()`'s `avatarVersion`); `CollaboratorPresence` draws
`getAvatarUrl(id, avatarVersion)` for each person whose presence carries a
version (the page's own `user` takes `avatarVersion` from the editor page).
Radix keeps the initials until the picture loads and when it fails (404, no
network). The offline list's tiles and the offline document page pass no
avatar, and the offline snapshot's `owner` stays `{ email, fullName }` (the
editor's Recent hands it only those), so earlier snapshots read as before.
Comments, notifications and history draw no avatars (the spec's «Вне эпика»).

Google sign-in on the backend (ADR-0026; ticket google-sign-in/02; the interface is "Google sign-in in the interface" below;
`backend/src/packages/google-sign-in/`, `backend/src/libs/packages/oidc-client/`,
`backend/src/libs/packages/fake-oidc-provider/`; migration `0023`). Table
`user_identities` (`user_id` cascades on user delete, `provider` `google` by a
check, `subject` the provider's `sub`, `email` the address Google reported at
the link, checks on all three; unique `(provider, subject)` and unique
`(user_id, provider)`, so a Google subject belongs to one account and an
account has one Google identity). **`users.password_hash` is nullable**: an
account made through Google has no password. `UserEntity.getPasswordHash()`
answers `string | null` and `hasPassword()` says which; `GET /auth/me` carries
`hasPassword`. Four places read the hash and none lets `null` reach
`encrypt.verify`: password sign-in (a `null` hash is verified against
`DUMMY_PASSWORD_HASH` like an unknown email, a match with it never counts, so the
answer and the timing are a plain 401), and `POST /account/password`,
`POST /account/email` and `POST /account/delete`, which answer 409 `{ code:
"password-required" }` (`AccountErrorCode.PASSWORD_REQUIRED`) right after the
429 and the read of the user, before `same-email` and `email-mismatch`, and write
nothing. Environment (Zod): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (both or
neither: one alone stops the start) and `GOOGLE_ISSUER` (default
`https://accounts.google.com`; https with no trailing slash, query or fragment,
http only outside production, which is how the fake provider is used); all
empty means Google is off and `config.google` is `null`; the redirect URI is
`FRONTEND_ORIGIN` + `/api/auth/google/callback`. Off, `GET /auth/google` answers
`{ enabled: false }` and the other two routes 404. Routes of the `auth`
controller: `GET /auth/google` (`{ enabled }`), `POST /auth/google/authorization
{ state, nonce, codeChallenge }` → `{ url }` (the authorization URL; the PKCE
verifier stays with Next) and `POST /auth/google { code, codeVerifier, nonce }`;
bodies `z.strictObject`, 4 KiB. Order of refusals: 404 (off), 413, 422, 429 (the
sign-in buckets of password sign-in, **shared**: `createSignInLimiters`, per
client address and per normalized email), the provider's errors (502
`google-unavailable`, 401 `google-rejected`, 422 `email-unverified`), then the
database. Outcomes of `POST /auth/google`: a known `sub` signs in (200, even if
the account's address changed since); a new address makes the user with no
password, the identity and the session in one transaction (201); an address
taken by an account that has no Google identity is 409 `link-required` with
`{ linkToken, email }` and nothing written (ticket 03 spends the token); one
taken by an account with another Google identity is 409 `already-linked`. Two
sign-ins racing for one new address end on the unique indexes and are re-read:
the loser gets `already-linked` or `link-required` by what the winner is, never
a 500. `OidcClient` (`openid-client` 6.9.0, pinned) discovers the issuer (cached
an hour, one request in flight), calls `enableNonRepudiationChecks` in that one
place (without it a forged signature is accepted; tests push `bad-signature` and
`unknown-kid` through the real exchange), exchanges the code with PKCE, and
checks `iss`, `aud`/`azp`, `exp` (60 s tolerance), `nonce`, `alg` and
`email_verified`; the library's JWKS cache is 300 s. `PendingLinkStore` keeps a
pending link in memory only: keyed by the SHA-256 of the token, 10 minutes, one
use, one entry per `(kind, subject)`, at most 1000. Logs hold an event name and
a reason, never a code, token, `sub`, email or name. **The fake provider**
(`createFakeOidcProvider`, a `Bun.serve` on 127.0.0.1) serves discovery,
`/authorize`, `/token`, `/jwks` and `/__control/*`, signs with a key made at
start and can be told to misbehave (`bad-signature`, `unknown-kid`, `wrong-aud`,
`wrong-iss`, `wrong-nonce`, `expired`, `email-unverified`, `alg-none`, `alg-hs256`
and others); every test of the epic runs on it, never on the real Google, and
`pnpm --filter @driftless/backend google:fake-provider` starts it alone for the
e2e of ticket 07. **Link at sign-in** (ticket google-sign-in/03; the screen is
"Google sign-in in the interface" below): `POST /auth/google/link { linkToken, password }` (`AuthApiPath.GOOGLE_LINK`,
`googleLinkRequestValidationSchema`: `linkToken` 43 base64url characters, `password` read by length;
`z.strictObject`, 4 KiB, 404 with Google off) links the Google identity of a pending link made by the 409
`link-required` to that account, by its password. Order of refusals: 413, 422, 429 (the sign-in bucket of the
client address), 404 `link-expired` (`PendingLinkStore.peek`; unknown, expired, spent or a link of the settings
kind), 429 (the sign-in bucket of the link's address, the map password sign-in uses; the process bucket only
warns), 409 `account-changed` (the account is gone or its address is no longer the link's), 401 (the body of a
wrong password at `POST /auth/sign-in`; an account with no password is verified against
`DUMMY_PASSWORD_HASH`, the same 401), then the link is spent (`take`; a parallel request that spent it first is
404) and one transaction answers 409 `already-linked`, 409 `identity-taken` (the unique indexes decide a
race) or inserts the `user_identities` row (the Google address at that moment) and the session (the
forwarded user agent) and answers 200 with the body of a sign-in. A spent link is: success and the three 409s;
a typo (401), 422, 429 and 404 leave it. After the commit the `google-linked` mail goes to the account's
address through `notifyDetached` (`getGoogleLinkedMail`, `google-sign-in/libs/helpers/`), the Google address
masked by `maskEmail`, no name. Logs hold `link-refused` and a reason. Tests: `google-sign-in.test.ts`, `pending-link-store.test.ts`, `pending-link-store.test.ts`,
`oidc-client.test.ts`, `fake-oidc-provider.test.ts`, the config and entity cases.
A real sign-in with Google is not tested (the owner's step).

Google in the account settings and "Set a password" (ADR-0026, decisions 3 and 5-9; ticket
google-sign-in/04; no migration; the screen is "Google in the settings' interface" below). Routes of the `account` controller,
`AccountApiPath.GOOGLE` (`/google`), `GOOGLE_PENDING`, `GOOGLE_DISCONNECT` and `PASSWORD_SETUP`
(`/password/setup`), all behind `sessionPlugin`, bodies `z.strictObject` up to 4 KiB (413 before the read, 422
`{ message }` off the schema). The four `/account/google*` routes are 404 with Google off, **before** the
session is read (the controller's `isGoogleEnabled`; `AccountService` takes its `google` collaborators,
`identityRepository`, `oidcClient` and `pendingLinkStore`, only then); `password/setup` is not a Google route
and always exists. `GET /account/google` → `{ identity: { email, linkedAt } | null, hasPassword }`, a read with
no bucket. `POST /account/google/pending { code, codeVerifier, nonce }` (the fields and the exchange of `POST
/auth/google`, the `OidcClient`) spends the `PROFILE` bucket, then 409 `already-linked` before any call to
Google, 502 `google-unavailable` / 401 `google-rejected` / 422 `email-unverified`, 409 `identity-taken` (the
subject is already known), and keeps a `settings` pending link of the caller in the shared
`PendingLinkStore`; the answer is `{ linkToken, email }` (the Google address, normalized), nothing is written
to the database. `POST /account/google { linkToken, password }` (`AccountService.linkGoogle`): the `PASSWORD`
bucket (5 in 15 minutes per user, **shared** with the password change, the email change and the deletion,
wrong guesses count), 401 for an account gone, **409 `password-required`** for an account with no password
(before the link is read), 404 `link-expired` (unknown, expired, spent, another caller's or a sign-in link;
nothing spent), 403 `wrong-password` (the link stays), then the link is spent and in one transaction 409
`already-linked` or `identity-taken` (the unique indexes decide a race; the refusals spend the link) or the
identity, answer 200 `{ identity: { email, linkedAt } }`; after the commit the `google-linked` mail goes to the
account's address. `POST /account/google/disconnect { password }` (a `POST`, not a `DELETE` with a body:
decision 6): the `PASSWORD` bucket, 401, 409 `password-required`, 409 `not-linked`
(`GoogleSignInErrorCode.NOT_LINKED`), 403 `wrong-password`, then in one transaction the identity is deleted
(`UserIdentityRepository.deleteByUserId`) and every other session (`SessionService.revokeOthersOfUser`);
after the commit `announceRevoked` closes their connections (4401), the current session stays, and the
`google-unlinked` mail goes to the account, the Google address masked, answer 204. `POST
/account/password/setup` (no body, an empty one or `{}`; `AccountService.requestPasswordSetup`): the
`PASSWORD` bucket, 401, then **409 `password-already-set`** (`AccountErrorCode`) for an account that has a
password, then `PasswordResetService.requestSetup`: the reset's per-address bucket (3 an hour, **shared** with
anonymous requests for the same address) and then the process bucket, **429 with `Retry-After`** when either is
empty (unlike the anonymous request, whose 202 hides the state; the earlier token stays valid), else a token
in `password_reset_tokens` (the same table, hash, one hour and one use as a reset), the `password-setup` mail
with the link `FRONTEND_ORIGIN/reset-password#token=` and 202 `{ message }`. The link is confirmed by the
existing `POST /auth/password-reset/confirm`, which sets the password and ends every session. **The anonymous
`POST /auth/password-reset/request` picks the kind by the account's state** (no password: `password-setup`,
else `password-reset`; the answer and the buckets are the same). The mails (`getGoogleUnlinkedMail`,
`getPasswordSetupMail`, texts of ADR-0026, decision 4) go through `notifyDetached` to the account's address,
the Google address only as `maskEmail`, no name. The 409 `password-required` of the email change, the deletion
and the password change (`requirePasswordHash`, ticket 02) is now final: the one check, right after the 429
and the read of the user, before the body's own refusals and before `encrypt.verify`. An email change keeps the
Google identity (the subject signs in to the same account). Logs hold an event name and a reason only. Tests:
`account-google.test.ts` (the fake provider and `InMemoryMailer`).

Google sign-in in the interface (ADR-0026, decision 11; ticket google-sign-in/05;
`frontend/src/packages/google-sign-in/`, `frontend/src/_pages/(auth)/`,
`frontend/src/_pages/auth-complete/`; no migration, no backend change). The
browser never talks to the backend or to a secret: two route handlers and one
screen carry the flow, against the backend of "Google sign-in on the backend"
above. **Enabled**: `getGoogleEnabled` (`packages/google-sign-in/api/`,
`GET /auth/google`, `cache()` per render) is read by `/sign-in` and `/sign-up`;
an error or an answer off the schema is "off", and then the pages are as they
were. On: `GoogleButton` draws "Continue with Google" as a plain `<a>` (not a
`Link`, which would prefetch a route handler) to `/api/auth/google/start?next=`
(`next` only when `getSafeNextPath` accepts it) and an "or" separator before the
form. **`GET /api/auth/google/start`** (`getGoogleStartResponse`) reads only
`next`, through `getSafeNextPath`, and `intent`, which counts only as `link`
("Google in the settings' interface" below; anything else is a plain sign-in), asks `POST /auth/google/authorization {}`
with the forwarded client headers, keeps `{ state, nonce, codeVerifier, next,
intent }` in the cookie `google-oauth` (httpOnly, SameSite=Lax because the
callback is a top-level navigation from another site, `Path=/api/auth/google`,
10 minutes, `Secure` outside development) and answers 302 to the backend's
`url`; a 404 or 502 of the backend is `/sign-in?status=google-unavailable`,
anything else `google-failed`. **`GET /api/auth/google/callback`**
(`getGoogleCallbackResponse`) reads and deletes `google-oauth` in every outcome;
a missing or broken cookie (Zod), a `state` that is missing, empty, repeated or
different (`isSameState`: both hashed, `timingSafeEqual`), an `error` from
Google (`access_denied` is `google-cancelled`, any other `google-failed`) and a
missing or repeated `code` end without calling the backend and without a
session. Otherwise `POST /auth/google { code, codeVerifier, nonce }` with
`X-Driftless-Client-Address` and `X-Driftless-User-Agent`
(`getForwardedClientHeaders`, now also exported by `packages/users/api/`); it
reads the body itself through `requestApiStream`, since `requestApi` keeps only a
refusal's message and `code`, and 409 `link-required` also carries the token. A
200 or 201 opens the session with `startSession` (the session package stays the
only writer of `session` and `session-expires`) and goes to
`/auth/complete?next=`; 409 `link-required` sets the cookie `google-link`
(`{ linkToken, email }`, httpOnly, Lax, `Path=/`, 10 minutes, Zod on read, a
broken one counts as missing) and goes to `/sign-in/link-google?next=`; the rest
are statuses of `/sign-in` (`GoogleSignInStatus`, with `next` kept): 409
`already-linked` `google-already-linked`, 422 `email-unverified`
`google-email-unverified`, 502 `google-unavailable` `google-unavailable`, and
401, 429 and anything unexpected `google-failed`. The redirects carry a relative
`Location`. `proxy.ts`'s matcher is unchanged: both handlers are outside
`APP_ROUTE_ACCESS` and check their cookies themselves; the service worker
already ignores `/auth/*` and `/api/*` (`get-request-route.test.ts` names
`/auth/complete` and both handlers). **`/auth/complete`**
(`AppRoute.AUTH_COMPLETE`, `SIGNED_IN`) is a server component that asks
`getCurrentUser()` (so neither id nor address is in the URL; no session is
sign-in, a rejected one `/session-expired`) and gives `{ userId, email, next }`
to `AuthCompleteClient`, which does what the sign-in form does after its action:
`writeLastUser` over any earlier user, `recordSessionMarker`, each bounded by
`LAST_USER_WRITE_TIMEOUT` (`settleWithin`), then `router.replace(next or "/")`
(checked again); it runs once under Strict Mode and shows "Signing you in…".
**`/sign-in/link-google`** (`AppRoute.SIGN_IN_LINK_GOOGLE`, `SIGNED_OUT`, with
the sign-in aside) reads `google-link` on the server (none: back to `/sign-in`),
says "An account with <address> already exists. Enter its password to connect
Google." and holds `LinkGoogleForm`: a password field, "Connect Google"
(one request at a time, `aria-disabled`), "Forgot password?" to
`/forgot-password?source=google-link` and "Cancel" (`googleLinkCancelAction`
deletes the cookie, back to `/sign-in`). `googleLinkAction(password, next)`
reads the token from the cookie (the browser never holds it), sends
`POST /auth/google/link` and answers: success (the session by `startSession`,
cookie deleted, the form goes to `/auth/complete?next=`); a wrong password
(401), 422, 429 and a failure to reach the backend stay on the screen as a
`role="alert"` with the text kept and the link unspent; a 404 `link-expired` and
a 409 `account-changed` (`google-link-expired`), `already-linked`
(`google-already-linked`) or `identity-taken` (`google-identity-taken`) spent the
link, so the cookie is deleted and the answer is a `/sign-in?status=` path.
**`/forgot-password`** is now a server component with `searchParams`: with
`?source=google-link` it reads `google-link` and hands the form `defaultEmail`
(a flag in the URL, never the address; editable; no flag or a broken cookie is
the empty field of before). **Statuses** (`SignInStatus`, `SIGN_IN_STATUS_MESSAGES`):
`google-failed`, `google-cancelled`, `google-unavailable`,
`google-email-unverified`, `google-already-linked`, `google-identity-taken`,
`google-link-expired`, shown in the sign-in page's `role="status"` line; none
names its cause in more detail than the person needs. Tests:
`get-google-start-response.test.ts`, `get-google-callback-response.test.ts`,
`get-google-enabled.test.ts`, `google-link.action.test.ts`,
`link-google.test.tsx`, `auth-complete.test.tsx`, the Google cases of
`sign-in.test.tsx`, `sign-up.test.tsx` and `reset-password.test.tsx`
(forgot-password), `get-access-redirect.helper.test.ts`,
`sw/get-request-route.test.ts`. A real sign-in with Google is the owner's step.

Google in the settings' interface (ADR-0026, decisions 5-9 and 11; ticket
google-sign-in/06; `frontend/src/_pages/settings/`, `frontend/src/packages/google-sign-in/`,
`frontend/src/packages/users/`; no migration, no backend change). **The link
flow.** `GET /api/auth/google/start?intent=link&next=/settings`: only the value
`link` makes a settings link (any other `intent` is a plain sign-in); with no
`session` cookie it goes to `/sign-in?next=/settings` and asks nothing, else it
makes the same `POST /auth/google/authorization {}` request, keeps `intent:
"link"` and `next: null` in `google-oauth` and returns to `/settings` whatever
`next` says (a failure of the start is `/settings?google=unavailable|failed`).
`GET /api/auth/google/callback` reads the intent from the cookie only; for a
link it calls `POST /account/google/pending { code, codeVerifier, nonce }` with
the session (`requestApiStreamWithSession`, called with `isUnauthorizedPassedOn`
since a 401 of this route is either a dead session, which goes to
`/session-expired?next=/settings`, or the provider's `google-rejected`, which is
`failed`), keeps `{ linkToken, email }` in the same `google-link` cookie and goes
to `/settings?google=confirm`; the other outcomes are `?google=` `cancelled`
(`access_denied`), `failed`, `unavailable`, `email-unverified`, `already-linked`
and `identity-taken` (`GoogleSettingsStatus`). **The page.** `SettingsPage`
reads `GET /account/google` (`accountGoogleGetAction`: `identity`, `hasPassword`;
404 or a failed read is "Google off": the section is not drawn and the account
is taken to have a password), `?google=` (only the listed values) and, for
`confirm`, the address of the `google-link` cookie (`getGoogleLink`). The
"Connected accounts" section (`ConnectedAccountsSection`, after Email) says
"Google: <address>" or "Not connected". Connect Google (an account with a
password) is a plain link into the flow; at `?google=confirm` the section asks
for the current password and `accountGoogleLinkAction` reads the token from the
cookie on the server and sends `POST /account/google { linkToken, password }`;
the address shown comes only from the answer, in a polite `role="status"`
line, then `router.refresh()`. A wrong password or 429 is a `role="alert"` with
the password kept and the link unspent; `identity-taken`, `already-linked` and
`link-expired` (and a missing cookie) spent it: the cookie is deleted, the
section says so and offers Connect Google again; Cancel deletes the cookie
(`googleLinkCancelAction`). Disconnect asks the password
(`accountGoogleDisconnectAction`, `POST /account/google/disconnect`), shows "Not
connected" only after the answer, says "Your other sessions were signed out." and
reads the sessions again. `?google=failed|cancelled|unavailable|email-unverified|already-linked|identity-taken`
is a status line. **No password.** The Password section is "Set a password"
with one button, "Email me a link" (`accountPasswordSetupAction`, `POST
/account/password/setup`; the server's message in a status line, 429 and the
rest in an alert; a 409 `password-already-set` brings the ordinary change
form). Email, Delete account and Disconnect show "Set a password first to
change your email" / "… to delete your account" / "… to disconnect Google" with a
link to `#password-section` (`PASSWORD_SECTION_ID`) and no fields, and so does
a 409 `password-required` the server answers (the password was removed in another tab:
`AccountDeletionRefusal` gained `password-required`). `requestAccount` maps the new
codes (`password-required`, `password-already-set`, `already-linked`,
`identity-taken`, `not-linked`, `link-expired`) before the status, and a 409 with
a code it does not know is `error`: only an uncoded 409 is the email change's
`email-taken`. Every form is one request at a time (`aria-disabled`, a second
submit is ignored) and focus goes to the section's heading after a change. Tests:
`account-settings-google.test.tsx`, `account-actions.test.ts`, the link cases of
`get-google-start-response.test.ts` and `get-google-callback-response.test.ts`.

Migration `0011_cool_warstar` adds history and reservation tables, a durable UUID
`documents.generation`, a separate monotonic history counter, and membership
floors. The existing `documents.version` still counts room writes. This migration
does not change the collaboration protocol or enable generation replacement.

Driftless is a TypeScript **pnpm monorepo** (pnpm 11, Node + Bun) with three
workspace packages. It is **early**: the backend serves the `auth`
controller (`POST /auth/sign-up` and `POST /auth/sign-in` open a session in
the database, `POST /auth/sign-out` revokes it, `GET /auth/me` returns the
session's user, and the password reset of ticket account/03 below the
Mail paragraph), the `account` controller (the caller's password and
sessions, ticket account/04, name and email, ticket account/05, "Account
settings", deletion, ticket account/06, "Account deletion", and the avatar,
ticket account/07, "Own avatar") and the `documents` controller (`POST /documents`, which
the new document's first edit calls with its Y.Doc state,
`GET /documents/:id`, and `GET /documents`, the caller's list, which the
Documents screen and the editor sidebar call; a document changes only
through its collaboration room, there is no `PATCH`; and the owner's
`POST /documents/{archive,unarchive,trash,restore,purge}`, ADR-0011, which
the editor's "More options" menu and its Trash view call, ticket
archive-and-trash/03, and the Documents screen's row menus and selection
bar, ticket archive-and-trash/05), the owner's sharing
routes under
`/documents/:id/…` and the `share-links` controller
(`POST /share-links/:token/join`; ADR-0008, called by `/share/[token]`),
and real-time editing (ADR-0010; `backend/src/packages/collaboration/`):
`POST /documents/:id/collaboration-ticket` and the websocket endpoint
`GET /collaboration/:protocol/:documentId`, which the editor of
`/documents/[id]` and the created `/documents/new` connect to (tickets
collaboration/02 and 03), the
frontend has
its first screens (`/sign-in`, `/sign-up`, and `/` — the Documents screen
behind sign-in: the user's documents from `GET /documents` (`getDocuments`,
`frontend/src/packages/documents/api/`): "All documents", the user's own
and shared active documents in one list (ADR-0013, decisions 1 and 3;
ticket unified-documents-list/02, its «Решения»), the `tab` and `scope`
`all` (`DocumentListScope.ALL`). ADR-0013 removed the separate tab of
documents shared with the user, its `scope` and its owner filter
(decisions 3, 6 and 8; ticket unified-documents-list/05): an old link to
that tab opens "All documents" without a redirect, as any unknown `tab`
does. Each row is built from the item's `owner` and
`access` (`getDocumentListItems`): `sharing` is `null` for the user's
own, else `{ ownerAvatar, ownerEmail, ownerFullName, role }`. A shared row (ADR-0013,
decision 4; ticket unified-documents-list/03, its «Решено при
согласовании») shows the owner's avatar (initials of `ownerFullName` by
`getNameParts`, `AvatarTone.MEDIUM`, or the owner's picture: "Other users'
avatars"; the user's own rows have the user's `DARK` one). A shared card (a tile, below) draws it with `SharedByLabel`:
only the avatar, with "<name> · <email> · <role>" in its `title`, a hint
for the mouse, and a hidden text a screen reader hears, "Shared by Ada
Lovelace, ada@example.com, Can edit" (the avatar is `aria-hidden`); the
label has no other form since ticket documents-redesign/04. The table
(ADR-0015, decision 5; ticket documents-redesign/04, its «Результат»)
draws the owner and the role in two columns of its own, "Owner" and
"Access", described with Columns below; an own row has the user's avatar
and "You" in "Owner" (`documents.tsx` hands the table the user's avatar
as it does the cards), and "Last edited" is the time only, in every row:
the old "· You" after an own row's time is gone, since "Owner" says it and
a member may edit too. A shared row carries the design's "Shared" badge
(`SharedBadge`, drawn as the editor's `ArchivedBadge`): after the title in
the table, outside the link, whose name stays the title, `shrink-0` while
the title is cut, read as plain text, there with "Owner" and "Access" hidden too; in a
card it is in the footer, between the owner's avatar and the edit time
(ADR-0015, ticket documents-redesign/01). A row whose document has a local
copy of the signed-in user in this browser shows "Unsent changes" after
the title in the table (after "Shared" when both show), and in a card in
a row of its own below the excerpt, drawn as "Shared" is (ADR-0014, decision 9; see "Unsent changes on the Documents
screen"). A shared row has no "…" menu and no selection checkbox (ticket
unified-documents-list/04, below) —
the card view (a grid of tiles in groups, below), the user's first 24
documents by default, a table with row selection at `/?view=table`, paged
by
`&page=N` (links; a page past the last one redirects to the last), an empty
state with "New document" when there are none ("Documents you create or
that others share with you show up here, the most recently edited
first."); at
`/?tab=archived` (the sidebar's "Archive") the user's archive and at
`/?tab=trashed` (its "Trash", under Archive) the user's documents in
Trash (ADR-0011, decision 9; ticket archive-and-trash/04, its
«Решения»), both from `getDocuments(page, scope)` with
`scope=archived` / `scope=trashed` and the same list schema, in the same
views and pages, with the headings and page titles "Archive" / "Archive ·
Syncpad" and "Trash" / "Trash · Syncpad" and empty states without "New
document" ("No archived documents"; "Trash is empty", which says Trash
keeps a document `DOCUMENT_TRASH_RETENTION_DAYS` = 30 days). An archive
row is drawn like an own one; a Trash row (it opens the deleted
document's view) shows "Deleted <getRelativeTimeLabel>" ("Deleted 2 days
ago", "Deleted 21 Sep") and "Deleted forever in N days": UTC calendar
days from today to `trashedAt` + 30 days, the date the editor's Trash
banner names, through `Intl.RelativeTimeFormat` (`numeric: "auto"`), so
"in 30 days" right after the move, then "tomorrow" and "today" on that
date — also once the moment has passed and the hourly purge has not yet
run (never "1 day ago"). In the card view these take the avatar's and
the edit time's places, as two lines ("Deleted forever in N days", then
"Deleted 2 days ago"; the 220px tile holds no more than one on a line),
under the heading "Recently deleted", in the
table the dated column is "Deleted" (both labels) instead of "Last
edited", and the header's sort button says "Deleted". The days
come from `getTrashPurgeDays`, the editor's Trash banner's too, so the
list and the banner name the same day. Any other `tab` (a repeated one
too, and `owned`, the default tab's name before ADR-0013, decision 8) is
"All documents"; the
sidebar shows the count only on the current tab's item, from that list's
`unfilteredTotal`, so the screen makes one list request. Filters, order
and search live in the URL (ADR-0012, decision 5; ticket
document-filters/02): `edited` (`today`, `7d`, `30d`), `title`, `q` and
`sort`, the names and values of `GET /documents`, in the URL's fixed
order `tab`, `view`, `q`, `edited`, `title`, `sort`, `page`
(`getDocumentsPath`, which leaves out
defaults: empty or blank text, the default sort
`getDefaultDocumentListSort(tab, hasQuery)` — relevance with a `q`, else the
tab's —, page 1; text trimmed; an explicit `sort=relevance-desc` without a
`q` is dropped).
`getDocumentsQuery(searchParams, tab)` reads them key by key through
`documentListQueryValidationSchema` with the tab as `scope`: an invalid,
empty, repeated or misplaced key (`sort=deleted-*` off Trash) and the
default sort are absent, the others stay, so the page never sends a
query the backend refuses; any other key of the URL is not read. The
page passes them to
`getDocuments`, the redirect from a
page past the last one keeps them, and so do the view switch, the page
links and the row actions' return path; the sidebar's tab links drop
them (and `view`, as before). The header's Filter button
(`DocumentsFilter`, a client component: shadcn `Popover`, `RadioGroup`,
`Input`; in both views, "Filter · N" with N active filters, named
"Filter, N active") opens "Filter documents": "Edited" (Any time, Today,
Last 7 days, Last 30 days; on Trash too the last edit), "Title contains"
and "Clear filters" (which also clears `q`
and keeps `sort`). A change is `router.replace(path, { scroll: false })`
with page 1: the period at once, a text 300 ms after the last keystroke
(`DOCUMENTS_FILTER_DELAY`), and what is still waiting at once when the
panel closes. The panel's fields are its own while it is open (the URL
follows them, never back, so a trailing space survives; the text takes at
most 200 characters; a URL change the panel did not ask for, such as
Back, cancels a text still waiting); Next keeps the
page's client components when only search parameters change, and
`scroll: false` keeps it from focusing the segment, so the panel stays
open with focus in its field. The header reads "3 of 12 documents"
(`total` of `unfilteredTotal`) while a filter or `q` is set
(`hasDocumentsFilters`), else "12 documents", in an `aria-live="polite"`
line, so a screen reader hears the new count after a filter. With `unfilteredTotal` 0
the tab's empty state shows; with `total` 0 above it, `DocumentsNoResults`:
"No documents match your filters" and a "Clear filters" link (the URL
without `q`, `edited`, `title`; `sort` and `view` stay;
`removeDocumentsFilters`), no "New document". The card view asks for and
shows the first 24 documents (`DOCUMENTS_CARD_LIMIT`, `pageSize=24`; the
table asks for its page of 8, `DOCUMENTS_PAGE_SIZE`, which a test keeps
within `BULK_IDS_MAX`), and with `total` over 24 a "Show all N in table"
link under the last section to the table with the same state. Sorting (ADR-0012,
decisions 3 and 8; ticket document-filters/03, its «Решения»): the
header's sort button (`DocumentsSortMenu`, a shadcn `DropdownMenu`, in
both views, between Filter and Columns / the view switch) names the order
on screen — `DOCUMENTS_SORTS[sort].label`, "Last edited", "Created,
oldest first", "Title A–Z", on Trash "Deleted"; named "Sort by <label>",
and Radix names the menu by it — and opens two radio groups, "Sort by"
(Last edited, Created, Title; on Trash Deleted first:
`DOCUMENTS_TAB_SORT_KEYS`; while a `q` is set "Relevance" goes first on
every tab, is the checked default, has one direction so the "Order" group
is not drawn, and the button reads "Relevance") and "Order" (Newest first / Oldest first, for
Title A–Z / Z–A: `DOCUMENTS_SORT_KEYS`). A key takes its default
direction (A–Z for Title, newest first for the dates), a direction keeps
the key; the checked key or direction changes nothing (Radix calls
`onValueChange` for it too). In the table, "Name",
"Created" and "Last edited" / "Deleted" are buttons in their `th`: a click on the
current order's column turns its direction, on another column orders by
it in that default direction; only the current order's `th` carries
`aria-sort` (`ascending` / `descending`) and the chevron (turned up for
ascending); "Versions" does not sort; a list ordered by a
hidden column keeps its order and no `th` has `aria-sort`. Both replace the URL through `getDocumentsSortPath`
(`router.replace(path, { scroll: false })`: page 1, filters and `q`
kept, the tab's default order left out); the table is no longer keyed
by its page, so a sort from page 2 keeps focus on the heading; it
remembers its list's URL (`page` is a prop) and clears the selection
when that changes (page, order, filter, search), while a refresh of the
same URL drops only the rows that left. `getDocumentsSort(tab,
query)` is the order on screen; `DocumentsSortParts`,
`DocumentsSortKey` and `DocumentsSortDirection` split a `sort` value at
its dash. Ordered by anything but the edit date the card view's one
heading names the key, not the direction: "Recently created", "By title",
"Recently deleted"; ordered by the edit date it has groups (below).
Columns (ADR-0012, decision 7; ticket document-filters/05, its «Решено
при согласовании»): the table's "Columns" button (`DocumentsColumnsMenu`,
a shadcn `DropdownMenu` of `DropdownMenuCheckboxItem`s, table view only)
shows and hides "Owner" (on "All documents" only, first after "Name",
190px, shown by default, not a sort: the owner's avatar and full name,
"You" for the user's own; the email is not drawn, it is in the cell's
`title` and in the hidden text a screen reader hears, "Ada Lovelace,
ada@example.com", so two owners of one name differ), "Access" (on "All
documents" only, right after "Owner", 120px, shown by default, not a sort:
an icon and what the user may do, "Owner" with a crown in `muted-foreground`
for an own row, "Can edit" with a pencil, "Can view" with an eye in
`foreground-600`, the icon `foreground-400`, no colour:
`DOCUMENT_ACCESS_LABELS`, `DOCUMENT_ACCESS_ICONS`; ADR-0015, decision 5),
"Versions", "Created" and "Last edited" / on Trash "Deleted"
(`DOCUMENTS_TAB_COLUMNS`); "Name", the row selection and the "…" menu
always show and are not in the menu. A choice keeps the menu open (Space
and Enter toggle, Escape closes it and focus returns to the button).
"Created" (`createdLabel`, `getRelativeTimeLabel` of `createdAt`, UTC
like every list label; 120px, between "Versions" and "Last edited") is
hidden by default. The choice is one for every tab, kept in the cookie
`documents-hidden-columns`: the hidden names (`DOCUMENTS_COLUMNS`:
`owner`, `access`, `versions`, `created`, `edited`) joined by commas, written
URL-encoded (`versions%2Ccreated`; Next's `cookies()` decodes it); an
empty value hides nothing. `documents.tsx` reads it with `cookies()`
(`getHiddenDocumentColumns`: no cookie, an unknown name, a name twice,
spaces or empty names read as the default, `created` hidden, never part
of the list) and hands it to `DocumentsColumnsProvider` (a context around
the header and the table), so the server draws the table without those
columns and nothing moves at mount. In the browser the provider reads the
choice from `document.cookie` (`useSyncExternalStore`; the server's value
is only the snapshot for hydration), so a page Next restores from its
back/forward cache shows the current choice. A change writes the cookie
and the table drops or adds the column at once, no list request, no
`router.refresh()`; it is written from the browser
(`setHiddenDocumentColumnsCookie`: `document.cookie`, `Path=/`,
`Max-Age` one year, `SameSite=Lax`, `Secure` outside development, not
httpOnly: it holds no secret, and `libs/packages/session/` stays the
only code that touches `session`). Another browser tab sees the choice on
its next page load. The table is `table-fixed` and "Name" has no width,
so it takes the room a hidden column leaves; the table's `min-width`
keeps "Name" at 160px or more, and below that it scrolls sideways in its
container (ADR-0012, «Уточнение 2026-10-21 (Columns)»). The name
`shared-by`, from before "Owner", is unknown now: a cookie holding it
reads as the default once, the rest of that choice included. `access` is
a known name and `owner` kept its own: a cookie written before "Access"
(`versions,created`, `owner`) reads as it did, with "Access" shown. The
table's look is the design's "database" one (ticket
documents-redesign/04): no frame round it and no fill on the heading, only
the lines between rows (`border-muted`), and before each column name its
property icon (`DOCUMENTS_COLUMN_ICONS`: `type` for "Name", `user`, `key`,
`hash`, `calendar`, `clock`; `aria-hidden` inside the heading's button, so
a heading is still read as "Name", "Access"). A row is 40px, and 52px on
Trash, whose "Deleted" holds two lines; "Owner" is 190px, "Access" 120px,
and `min-width` counts both. A row has three more behaviours (ticket
documents-redesign/05, ADR-0015, decisions 5 and 6). "Open": after the
title and its badges a second `Link` to the same document, `ml-auto`, with
`tabIndex={-1}` and `aria-hidden="true"`, so the title stays the row's one
link and its name; it shows on hover over the row and while the title has
keyboard focus (`group-has-[a:focus-visible]/row`), and a device that cannot
hover (`hover: none`) does not draw it at all. The own row's checkbox is
`opacity-0` until hover, keyboard focus, its own checked state, a selected
row, or any selection on the page (`isSelectionActive` on the row, from
`selectedIds.size > 0`, written as `data-selecting="true"`, so every own
row's checkbox shows while one is selected), and always on a device that
cannot hover; it stays in the accessibility tree and the Tab order, only its
look hides ("Select all" always shows; a shared row has no checkbox).
"New document": under the rows of "All documents" only, on every page and
also while a filter or search is set, a `tfoot` (shadcn `TableFooter`, its
fill and top border replaced by a `border-muted` line) with one row, an
empty selection cell and a cell over the other columns (`colSpan` from the
visible columns) holding a `Link` with the `plus` icon (`aria-hidden`) to a
new draft. It is no row of the list: "Select all", the row count of `tbody`
and the selection never see it. The server builds its path
(`getNewDocumentPath(crypto.randomUUID())` in `documents.tsx`) and hands it
to the table as `newDocumentPath`: `DocumentsTable` is a client component,
and a `crypto.randomUUID()` in its render would give the server's HTML and
the browser two hrefs (a hydration error); a test holds that the table never
calls it.
Search (ADR-0012, decisions 2, 5 and 6; ticket document-filters/04, its
«Решения»): the sidebar's field (`SidebarSearch`,
`frontend/src/libs/components/sidebar-search/`, a client component
inside the shared `AppSidebar`; `role="search"`, labelled "Search
documents", `name="q"`, `maxLength` 200) is a GET form on `/`. It finds
`q` in the title or the excerpt, i.e. only the first 160 characters of
text after the title, not a word further down (ADR-0018 replaces this
with full-text search over the whole text; the backend has it since
tickets full-text-search/02–03, the screen below since 04). On the Documents screen
`DocumentsSidebar` hands it `getDocumentsSearchParameters(tab, view,
query)`: the URL on screen without `page`, as hidden fields around the
field in the URL's order, so a search keeps the tab, the table view, the
filters and `sort` and starts on page 1; the field shows the `q` on
screen (and follows it when the URL changes, focus kept) and its
placeholder names the tab (`DOCUMENTS_SEARCH_PLACEHOLDERS`: "Search",
which on "All documents" finds shared documents too, "Search archive",
"Search Trash"). In the editor
(`/documents/[id]`, `/documents/new`) it has no hidden fields: a search
there lists the user's own active documents. Enter is `router.push` of
that URL with `q` on one line (control characters and runs of whitespace
become one space, as stored titles and excerpts are) and trimmed, left
out when blank (Back returns to the
list before the search); without JavaScript the browser submits the
same form (`?q=` when blank, read as no search). Escape clears the
field. The header shows the search before Filter as "Search: <q>"
(`DocumentsSearchChip`, cut with an ellipsis at 240px, the whole text in
`title`) with a "Clear search" link to the same URL without `q`, which
puts focus in the sidebar's field (`SIDEBAR_SEARCH_INPUT_ID`) as it goes;
"Clear filters" and the tab links drop it too.
Results (ADR-0018, decisions 5 and 7; ticket full-text-search/04): with a
`q` the default order is `relevance-desc` on every tab, so the screen sends
no `sort` and the backend reads the same default
(`getDefaultDocumentListSort(tab, hasQuery)`); an explicit `sort=edited-desc`
(or any other order) is written to the URL and sent. `getDocumentsQuery`
reads `sort` beside the URL's `q` (`sort=relevance-desc` without one is
absent) and `getDocumentsPath` drops it without a `q`, so "Clear search" and
"Clear filters" never leave it behind. Ordered by relevance the card view is
one `section` named "Best matches", no date groups, and no table column has
`aria-sort`. A card whose document has a `snippet` shows it
(`SearchSnippet`, `_pages/documents/libs/components/search-snippet/`: plain
text cut by the `[start, end)` ranges into text nodes and `<mark>`s, never
HTML; `line-clamp-2`, the tile keeps its 140px and the excerpt's
`min-h-[37.5px]`; marks `bg-highlight-yellow` under `text-foreground`, and
`Mark` / `MarkText` in forced colours; the text starts at the word 16
characters before the first match, with an ellipsis, since the clamp
would otherwise hide a match late in the backend's fragment of up to 30
words: ticket full-text-search/05) in place of the excerpt, and the
excerpt when it has none (found by the title, the excerpt or `ILIKE` only).
The table does not show it: a row is 40px (52px on Trash) with a 13.5px
title, and a second line would not fit, so the table keeps its columns
(ticket full-text-search/04, its slice 3).
The "Recent" strip (ADR-0015, decisions 3 and 4; ticket
documents-redesign/03, its «Решено при согласовании»). Above the groups of
the card view, a `section` named "Recent" (`RecentStrip`,
`_pages/documents/libs/components/recent-strip/`; a clock icon, `aria-hidden`,
before the `h2`): the first six documents (`DOCUMENTS_RECENT_COUNT`) of the
same response, so the screen still makes one list request. It shows only
when `isRecentStripShown` says so: `tab` is `all`, the URL holds no `sort`
(the default order is left out of it, so `?sort=edited-desc` still shows
it; with a `q` the strip is hidden anyway), no `edited`, `title` or `q`, and `total` is above six (with six or
fewer it would repeat the first group whole). The page decides on the
server and hands `RecentDocuments` the flag, so the strip is in the HTML
and nothing shifts at mount; Archive, Trash, the table view, a filter, a
search and any other order have none, and "Clear filters" brings it back.
Its documents also stand in the groups below, as in the design. A tile is
168px wide in a row (`ul`, `grid-flow-col auto-cols-[168px]`) that scrolls
sideways inside itself, never the page (the ring and the hover shadow have
6px of padding, undone by an equal negative margin, since a scroll
container clips them): a 52px band fading from the document's tint to the
page, a 30px square with the letter on the band's lower edge, the title
(the link, `::after` over the whole tile, the ring as `DocumentTile`'s),
and the avatar and edit time. About four tiles show at 1024px, two at
768px. The user's own tile has the group tile's "…" (`DocumentRowMenu`
with "All documents"' actions: Move to…, Archive, Move to Trash, run by
the same `DocumentActionsProvider`, so the toast, Undo, the screen lock
and the focus on the `h1` are the same; owner's decision of 2026-11-18,
ADR-0015, «Уточнение 2026-11-18»; ticket documents-redesign/06): the
tile's last child, after the link in the document order (Tab reaches the
title first) and above its `::after`, drawn in the tile's top right corner
on the band (`absolute top-2 right-2`, bordered), so it never covers the
title and the title row keeps its width; shown on hover, keyboard focus, while its
menu is open and always where the device cannot hover. A tile has no
"Shared" badge (the group below has it); a shared document has no "…",
its owner's avatar and `SharedByLabel`'s hidden
"Shared by …", so the link is named by the title alone; the letter is
`aria-hidden`; a tile has no "Unsent changes" mark (the group's tile has
it). The colour is `getDocumentColor(id)` (FNV-1a, as `getPresenceColor`)
over `DOCUMENT_COLORS` (`as const`; the presence palette's eight keys, a
list of its own), so a rename never recolours a document and the
"Untitled" ones are not one colour; the letter is `getDocumentMonogram(title)`:
the first grapheme (`Intl.Segmenter`), upper-cased in "en" so the server
and the browser agree, "U" for a blank title. The classes of each key are
whole strings in `COLOR_CLASSES` (`satisfies Record<DocumentColor, …>`),
since Tailwind does not see a class built from `${key}`.
Groups of the card view (ADR-0015, decisions 1 and 2; ticket
documents-redesign/02, its «Решено при согласовании»). With the order
`edited-desc` (the default on "All documents" and Archive) or
`edited-asc`, on any tab (on Trash only when the URL asks for it: its
default is `deleted-desc`, one grid "Recently deleted"), the card view is
one `section` per group that has documents — "Today", "Previous 7 days",
"Earlier" (`DOCUMENT_EDITED_GROUPS`, `DOCUMENT_EDITED_GROUP_LABELS`) — each
with its own `h2` (`recent-heading-today`, …) and its own tile grid, newest
group first for `desc` and oldest first for `asc`, the documents of a group
in the order of the response. The heading has no count: only the first 24
are shown, and "Earlier · 5" would be untrue. Any other key (`created`,
`title`, `deleted`) is one section, headed by the key: a group laid over an
order the list does not have would say what the list does not. A document's
group is `editedGroup` of `DocumentListItem`, computed on the server in
`getDocumentListItems` from `updatedAt` and the same `now` as the labels:
UTC calendar days from the edit to today (`getCalendarDayDifference`) — 0
and fewer (a clock ahead included) Today, 1 to 6 Previous 7 days (the seven
days of the filter "Edited · Last 7 days", today included; "yesterday" to
"6 days ago"), 7 and more Earlier (a date label). A tile edited 22 hours
ago just before midnight UTC may read "22 hours ago" in Previous 7 days:
the groups are calendar days, as the filter is. "Activity" is in the first
section, "Show all N in table" under the last. The card view's request is
`pageSize=24` and its page is always 1 (no redirect for a page past the
last one; the table has it). The design's "This week" is not used.
The card view is a grid of tiles (`DocumentTile`,
`_pages/documents/libs/components/document-tile/`; ADR-0015, ticket
documents-redesign/01, the design's "Recent + by date" tile), a `ul` of
`repeat(auto-fill, minmax(min(220px, 100%), 1fr))` columns with a 16px
gap and no frame of its own: one column below about 460px, two from a
window of about 768px, three from 1004px, four from 1240px. A tile is an
`li` of at least 140px with its own `rounded-[10px] border`: the file
icon and the title (the link, with `after:absolute after:inset-0`, so the
whole tile is one click target and a screen reader hears one link; the
tile carries the ring of the link's keyboard focus, and in forced colours
an outline as well, since a box-shadow is not drawn there), two lines of
the excerpt (`line-clamp-2`, `foreground-600`, 7.8:1 on white; an empty
`excerpt` keeps the two lines' room and says nothing, no "Empty
document": it is empty for a document with only code and for one saved
before the backfill), and a footer: the user's own avatar, or the owner's
avatar and "Shared" for a shared document, and the edit time on the right
(a Trash tile has the two lines above instead). On hover the border
darkens (`foreground-300`), a shadow appears and, only under
`motion-safe`, the tile rises 1px (Tailwind 4 writes `-translate-y-px`
as the `translate` property, so the transition lists `translate`, not
`transform`; a 1px `::before` strip under the tile keeps the hover where
the tile has moved away from a pointer on its last pixel, which would
otherwise drop and raise it again). A word with no spaces in the excerpt
(a long URL) wraps (`break-words`). The title row is one line, the file
icon and the whole title: the "Unsent changes" badge (owner's decision of
2026-11-03) is not in it but a row of its own between the excerpt and the
footer, `self-start`, which exists only while the badge shows (after
mount, once the browser has read the store). A marked tile is then 158px
instead of 140px, the grid's row grows to it for its other tiles too
(their footers stay at the bottom, `mt-auto`) and the rows below move down
once by those 18px; the server's HTML and hydration have no row. The rows
of the user's own documents leave 18px at the title row's end for the
"…", so the button never covers the title. Avatars are the `sm` 22px ones
(the design draws 18px); the owner's avatar of a shared tile has its
`title` and is not a click target of its own (the tile's link is).
Every tile of the user's own documents, in the card view, and every row
of the table end with a "…" button, "More options for

<title>" (`DocumentRowMenu`, a shadcn `DropdownMenu`; in a card row the
link's sibling above its `::after`, never inside the `<a>`; in a tile it is
`absolute top-2 right-2` with a border, visible on hover, keyboard focus,
while its menu is open and always where the device cannot hover), and the
table's selection bar offers the same actions for every selected row
(ADR-0011, decision 9; ticket archive-and-trash/05, its «Решения»): the
tab's actions from `DOCUMENTS_TAB_ACTIONS` (`as const satisfies
Record<DocumentsTab, …>`) — All documents: Archive, Move to Trash;
Archive: Unarchive, Move to Trash; Trash: Restore, Delete forever. A
member neither archives nor trashes, so the actions take only the user's
own rows (ADR-0013, decision 5; ticket unified-documents-list/04, its
«Решено при согласовании»): a shared row of All documents has no "…"
(a shared tile has no placeholder for it any more: the edit time is not
in a column) and, in the table, no checkbox; its
selection and actions cells stay, empty. "Select all documents" selects
only the page's own rows and its checked / mixed state counts only them;
on a page with no own row it is `disabled` (same name, so the header
does not change), so the bar never holds another's document. The backend
still refuses another's id with 403. The bar keeps the inert "Share" on All documents only; "Move to…"
works (Spaces, below). `DocumentActionsProvider` (around the header and
the list in `documents.tsx`, with the URL on screen as `next`) runs them
through ticket 03's server actions: one request for all the documents (a
selection covers one table page, `DOCUMENTS_PAGE_SIZE` = 8 ≤
`BULK_IDS_MAX` = 50, which a test holds), then `router.refresh()` in a
transition. One request at a time on the screen, Undo included: while it
or its refresh is out every "…" button and bar action is `aria-disabled`
and ignored (refs for both, so a second click or an Undo in the same
tick is refused too). A server action that throws (network, 500) is the
generic error toast and frees the screen (`finally`); a Next navigation
error (a redirect after a 401, told apart by `unstable_rethrow`) shows
nothing and reads nothing again.
Move to Trash asks nothing and toasts "Moved to Trash" ("3 documents
moved to Trash") for 8 s with Undo, which restores every id it moved
(pressed while another request is out, it sends nothing and calls
`preventDefault`, so sonner keeps the toast open);
Delete forever asks first (`DocumentPurgeDialog`, an `AlertDialog`:
"Delete this document forever?" naming it, or "Delete N documents
forever?"); the others toast "Document archived" / "3 documents
archived" and so on. A refusal is `toast.error`: one document's with the
backend's message, several with one per reason ("Some of the selected
documents no longer exist. Nothing was changed.", the same for 403 and
409); a 404, 403 or 409 also refreshes the list, and the selection and
focus stay. After success the bar's selection is cleared, and the
selection drops a row that left the list on a refresh (back after Undo,
it is unselected). Focus still on the control the action came from (the
"…" button or its menu, the bar) or lost on the body goes to the page's
`h1` (`DOCUMENTS_HEADING_ID`, `tabIndex={-1}`) once the list is drawn
again: when the provider's `isPending` turns false, or on the mount of
the page drawn anew after the refresh redirected past the last page (the
request is module state, used once and valid 5 s, so a later mount,
Back from a document, moves nothing). The same happens after Undo and
after a 404/403/409 of one row whose refresh removed it. Focus the user
moved elsewhere stays. The row menu and the purge dialog return focus to
their button on close only if it is lost (`returnFocusOnClose`): Radix
closes the menu after its animation, which may end after the action; and
`/documents/[id]` — the document editor, also behind sign-in: it loads the
document from the backend (an id the backend answers 404 is a 404) and
edits it live with everyone who has it open (ADR-0010), read-only for a viewer, with Share and its dialog for
the owner; its sidebar's "Recent" lists the user's 5 most
recently edited documents, own and shared (`GET /documents`'s default list,
ADR-0013), the open one marked (if that list fails, only
the open document or draft — the editor still opens); and `/documents/new` — a
blank document the
sidebar's "New document" opens, the same editor with templates on a local
Y.Doc, created by its first edit and then edited live like any other) and
`shared`
holds the first contracts (`packages/users` — sign-in/sign-up DTOs, Zod
schemas, validation messages; `packages/auth` — API paths,
`AuthSessionResponseDto` and `AuthMeResponseDto` with their Zod schemas;
`packages/documents` — API paths, DTOs, the sharing contracts
(`DocumentRole`, `DocumentAccess`, `DocumentListScope`, `ShareLinksApiPath`),
the Tiptap content schema and the pure helpers `getLinkHref`, `sanitizeDocumentContent`, `getDocumentTitle`,
`getDocumentExcerpt`); `packages/collaboration` — `CollaborationApiPath`,
`CollaborationProtocol`, `CollaborationCloseCode`,
`CollaborationYjsMessageType`, the ticket DTOs and schemas,
`COLLABORATION_FRAGMENT_NAME` (`"default"`), `getDocumentSchemaVersion`,
the presence palette `PRESENCE_COLORS` (`PresenceColor`), `getPresenceColor`
and `CollaborationUser` with `collaborationUserValidationSchema`,
and the schema-free Yjs converters `documentContentToYXmlFragment` /
`yXmlFragmentToDocumentContent`, the check of a Y.Doc
`checkYjsDocument` (the room's and `POST /documents`') and the base64 pair
`encodeCollaborationState` / `decodeCollaborationState`, on `yjs` 13.6.33). Tests run on two runners: vitest for `shared` and `frontend`
(`vitest.config.ts` at the root) and `bun test` for `backend`, which relies on
Bun APIs that vitest's Node runtime lacks (ADR-0005). Root `pnpm test` runs both.

| Package    | Name                  | Stack                       | Role                                  |
| ---------- | --------------------- | --------------------------- | ------------------------------------- |
| `backend`  | `@driftless/backend`  | Hono on **Bun**             | HTTP API server                       |
| `frontend` | `@driftless/frontend` | **Next.js 16** (React 19)   | Web client (App Router + Tailwind v4) |
| `shared`   | `@driftless/shared`   | Plain TS (built with `tsc`) | Cross-package types, contracts        |

**Database:** PostgreSQL 18 in Docker Compose (`docker-compose.yml` at the root,
service `postgres`, databases `driftless` and `driftless_test`), accessed from
the backend through Drizzle ORM on the `postgres` driver (ADR-0005). The backend
reads its environment through `backend/src/libs/packages/config/` (Zod-validated;
a bad environment stops the server at startup) — copy `backend/.env.example` to
`backend/.env` (`PORT`, `DATABASE_URL`, `TEST_DATABASE_URL` and, since
ADR-0010, `FRONTEND_ORIGIN`: the bare origin a websocket upgrade must come
from, `http://localhost:3000` when not set). The first table is `users` (`backend/src/packages/users/`:
model, entity, repository); the repository is the one place an email is
trimmed and lowercased, and `UserEntity.toObject()` never carries the password
hash (`toNewObject()` does, for the repository; `getPasswordHash()` serves the
sign-in check). Passwords
are hashed with argon2id through `backend/src/libs/packages/encrypt/`
(`Bun.password`).

The second table is `sessions` (`backend/src/packages/sessions/`: model,
entity, repository, service with `create`, `findValid`, `revoke`,
`revokeAllOfUser`, `revokeOthersOfUser`, `revokeOfUser`, `listOfUser`, `touch`
and `announceRevoked`; `user_agent` and `last_used_at` since ticket account/04,
"Account settings" above; cascades on user delete). A session token is 32 random bytes from
`backend/src/libs/packages/token/`; only its SHA-256 hash is stored, and the
raw token leaves the backend once, in the sign-up or sign-in response
(`AuthSessionResponseDto`). Each frontend server action checks that response
against `authSessionResponseValidationSchema` (a mismatch becomes the generic
error result) and maps it to the client DTO `{ message, userId, email }`
(the user's id is no secret: the form writes it as the local copies' last
signed-in user), so the token never reaches the browser.

The third table is `documents` (`backend/src/packages/documents/`: model,
entity, repository, service, controller; ADR-0007): `owner_id` (cascades on
user delete), `title`, `excerpt` (text, default `''`), `content` (Tiptap
JSON in `jsonb`), `collaboration_state` (below), `version` (from 1; it
counts the room's writes, no longer a guard against overwriting),
timestamps, `archived_at` and `trashed_at` (`timestamptz`, nullable,
migration 0008; below), index `(owner_id, updated_at desc)`, a partial
index `(trashed_at) where trashed_at is not null` and two GIN trigram
indexes, `(title gin_trgm_ops)` and `(excerpt gin_trgm_ops)` (migrations
0009, a custom `CREATE EXTENSION IF NOT EXISTS pg_trgm`, and 0010; ADR-0012):
**the database must provide the `pg_trgm` extension and the ICU collation
`und-x-icu`** (the local `postgres:18-alpine` has both). Migration `0013` adds the
storage for full-text search (ADR-0018, decision 3; ticket
full-text-search/02): `search_text` (`text`, default `''`, the whole text
of the content, `getDocumentSearchText` in shared: every block in order,
the title heading, lists, quotes, callouts, table cells and code, joined by
a space, NFC, without `U+E000`/`U+E001`, cut on a word at
`DocumentValidationRule.SEARCH_TEXT_MAX_LENGTH` = 200 000 UTF-16 units),
`search_text_hash` (`text`, default `''`, SHA-256 hex of the title, U+0000
and the text: `getSearchTextHash`) and `search_vector` (`tsvector`, nullable,
a plain column with a GIN index `documents_search_vector_index`; value
`setweight(to_tsvector('simple', title), 'A') || setweight(to_tsvector('simple',
search_text), 'C')`, built by `getSearchVector`). `POST /documents` (`create`
and `createForDraft`) and restore always write all three with the content;
the room's write only when the hash of title and text changed: the room keeps
the hash it last wrote (`RoomEntry.savedSearchTextHash`), its first write
reads the row's `search_text_hash` and omits the columns when equal, so an
unchanged text costs no more than before and the GIN index is not touched. History points write none
of them. No list or document answer carries them (`documentColumns` and
`summaryColumns` omit them); rows older than the migration have `''` and no
vector until `pnpm --filter @driftless/backend db:backfill-search-text`
(`backfillDocumentSearchText`: batches by id, rows with an empty hash and
content, repeatable, leaves `updated_at` and `version`) fills them. Cost
(`pnpm --filter @driftless/backend bench:document-search-write`, ticket
result): on a 955 KB document an unchanged text adds about 1 ms to a 36 ms
room write, a changed one about 17 ms. Search at volume
(`pnpm --filter @driftless/backend bench:full-text-search`, ticket
full-text-search/05: 100 000 rows of English, Ukrainian and Russian text,
the reader owning 2 000 and a member of 500; the script tags its users by a
run label and deletes them at the end): a list page with `q` (count, page of
24 and snippets) takes 21 ms for a word matched by 250 accessible documents
and 43 ms for a 3-letter prefix (1 250 matches), 15 ms for a rare word and
about 100 ms for a word in half of the rows, against 5 ms with no `q`;
EXPLAIN uses `documents_search_vector_index` for the page and the count;
`ts_headline` for 24 rows takes 3 ms on ~2 KB texts, 40 ms on ~30 KB and
251 ms on 200 000 characters; the room's unchanged-text write costs 3 % more
(about 1 ms on 955 KB), a changed text about 17 ms more than before. All its routes sit behind
`sessionPlugin`, `POST /documents` also behind a 2 MiB body limit (413).
`GET /documents?page=&pageSize=&scope=&edited=&title=&q=&sort=`
(ADR-0012; page from 1, default 1; pageSize
1–50, default 8; scope `all`, `archived` or `trashed`
(`DocumentListScope`), absent means `all`; ADR-0013, decisions 6 and 8,
removed the scope of the documents shared with the caller, now in `all`,
with its owner filter, and renamed `owned` to `all`, so both old values
are 422 and an `owner` key is ignored like any key the schema does not
name; the filters `edited` (`today`,
`7d`, `30d`: `DocumentEditedWithin`, `updated_at` on or after the start of
the current UTC date in the database's clock, minus 0, 6 or 29 days),
`title` (substring of the title) and `q` (full text, below, or a substring of the title or of the excerpt):
texts trimmed, 1–200 characters (`DocumentValidationRule.LIST_TEXT_MAX_LENGTH`),
no control characters, matched with `ILIKE '%…%'` after
`escapeLikePattern` (`backend/src/libs/helpers/`: `\`, `%`, `_` are
literal), all joined with AND; `sort` one of `DocumentListSort`
(`edited-desc|asc`, `created-desc|asc`, `title-asc|desc`, `deleted-desc|asc`,
the last two `scope=trashed` only, and `relevance-desc`, only with `q`),
absent means
`getDefaultDocumentListSort(scope, hasQuery)` (shared: `relevance-desc` with
a `q` on every tab, else `deleted-desc` on Trash, `edited-desc` elsewhere;
the service passes `q !== undefined`); `id` follows every key in the same direction, a title sorts
`COLLATE "und-x-icu"` (`apple < Eagle < Éclair < Zebra`); anything
else, `1e1`, `""`, a text of spaces,
`deleted-*` without `scope=trashed`, `relevance-desc` without `q` and a
repeated key of the schema included, is 422 `{ message: "Invalid list query" }`; the rules between
keys live in the schema's `superRefine`, so the frontend reads a query by
the same rules) answers
`{ items, total, unfilteredTotal, page, pageSize }`
(`documentListResponseValidationSchema`): `total` counts the rows that
match the filters (the pages follow it), `unfilteredTotal` the list without
`edited`, `title` and `q` (inside the `space` / `folder` place when one is
named: that place is the baseline) — a second count in the same
transaction only when one of them is set, else equal to `total` (`sort` is
no filter); by default (and with `scope=all`; ADR-0013, decision 1;
ticket unified-documents-list/01, its «Решения») the caller's own and
shared active documents (neither archived nor in Trash; owner, or a member
in `document_members`) in one list, by `updated_at desc, id desc` — one
condition, `owner_id = caller OR id = any(array(<the caller's member
ids>))`, which PostgreSQL reads through a `BitmapOr` of the owner index and
the primary key and then sorts (about 1.5 ms a page for a user with 2000
own documents and 500 memberships among 100 000 rows; an `exists` or a
left join under the same OR read the whole table); `id` breaks ties —
each item `{ id, title, excerpt, version, createdAt, updatedAt, archivedAt,
trashedAt, owner: { id, email, fullName, avatarVersion }, access }` (the dates ISO, the last
two or `null`; `owner` the document's owner, the caller for their own;
`access` `"owner"`, else the member's role; ADR-0013, decision 2), in every
scope; `scope=archived` the caller's own
archived documents not in Trash, in the same order (the index, rows
of another state skipped); `scope=trashed` the caller's own documents in
Trash by `trashed_at desc, id desc`, both with `access: "owner"`. The owner is
never a member row (ADR-0008), so one count over the documents counts each
once. The list query
selects only those columns, never `content`, and the page and both counts are
read in one read-only REPEATABLE READ transaction
(`database.transaction(callback, config)`).
Search by `q` (ADR-0018, decisions 1, 5 and 7; ticket full-text-search/03):
the condition is `search_vector @@ to_tsquery('simple', $)` OR the old
`title ILIKE` OR `excerpt ILIKE`, so a part of a word, `a_b` and `50%` are
found as before and a word anywhere in the text is found too.
`getSearchTsquery` (`libs/helpers/`) builds the string from the words of `q`
only (runs of Unicode letters and digits, lower case, the first 10, each
`'word':*`, joined with `&`); no `tsquery` operator can be sent, and a `q`
with no word (`"++"`) uses the `ILIKE` branches alone. A document matches
when each word starts some word of the title or the text, so `100%` also
finds a document with `1000`. `relevance-desc` is the default with
`q` (ADR-0018, decision 5; ticket full-text-search/04), an explicit
`sort=edited-desc` and the like still work: `coalesce(ts_rank_cd(search_vector, query), 0) desc,
updated_at desc, id desc` — the title (weight A) outranks the text (C), a
row found only by `ILIKE` or with no vector yet ranks 0. Every item carries
`snippet: { text, matches } | null`: with `q`, a second query
(`findSnippetHeadlines`) runs `ts_headline('simple', <search_text without the
title heading it starts with>, query,
MaxFragments=1, MinWords=15, MaxWords=30)` with U+E000 / U+E001 marks for
the ids of the page only, in the same transaction, and `parseSnippet`
turns the marks into plain `text` and `[start, end)` ranges in UTF-16 units
(no HTML in the answer; PostgreSQL's parser drops anything tag-shaped from
the headline). `null` without `q`, for a row with no text, and when no word matched the text
after the title (found by the title or the excerpt, or by `ILIKE` only: the row
then shows its excerpt); the title heading, which `search_text` starts with,
is stripped by `starts_with(search_text, title)` (no heading: nothing stripped). The schema checks the ranges
(`0 ≤ start < end ≤ text.length`). Nothing of an inaccessible document is
read: the headline query takes only the ids the access-scoped page
returned. The trigram indexes serve the `ILIKE` branches and a search of three or more characters once the table is large (at 100 000
rows a `q` takes a `BitmapOr` of both); on a small table, a pattern under
three characters or a generic plan of the prepared statement the owner's
rows are filtered instead. `excerpt` is written with the
content on POST and by every room write, by `getDocumentExcerpt` (shared): the plain text
after the first heading (the title), on one line, cut at 160 code points on
a grapheme boundary with "…". Documents saved before migration 0004 have
`''` until `pnpm --filter @driftless/backend db:backfill-excerpts` (a
one-off Bun script on `DATABASE_URL`, batches by id, safe to rerun, leaves
`updated_at`) fills them. `POST /documents { state }` (ADR-0010, decision
6; `documentCreateValidationSchema`: `state` is the new document's
`Y.encodeStateAsUpdate` in standard base64, 1 to
`DocumentValidationRule.STATE_MAX_LENGTH` = 1.5 MiB characters, and an
optional `draftId`, a UUID, nothing else in the body) answers 201 with the
document at version 1. `draftId` (ticket collaboration-debt/02) is the
draft's `?draft=` id, stored in `documents.draft_id` (uuid, nullable,
migration 0007) under a partial unique index `(owner_id, draft_id) where
draft_id is not null`: the INSERT skips a taken pair (`ON CONFLICT … DO
NOTHING`, `DocumentRepository.createForDraft`) and the answer is 200 with
the document that draft already made, as stored — the repeat's own state
is checked (a bad one is still 422) but not written; another owner's
`draftId` never matches, and without one every create is new;
`GET /documents/:id` 200; each document answer carries the caller's
`access`: `"owner" | "editor" | "viewer"` and `archivedAt`, `trashedAt`.
Every query is scoped by access,
owner or member (ADR-0008), and by Trash (ADR-0011, decision 3): reading
(`findAccessible`, `GET /documents/:id`) takes the owner in any state and
a member only while `trashed_at` is null; working with it
(`findAccessibleVersion`: the collaboration ticket, the upgrade, the
owner's sharing routes; `findAccessibleCollaborationState`: opening a
room) takes nobody while it is in Trash, the owner neither. A document
the caller has no access to, a
missing id and a malformed one all get the same 404
`{ message: "Document not found" }` (the service's
`DocumentNotFoundError`). The service decodes the state into a Y.Doc
(`readDocumentState`, `libs/helpers/`) and checks it as a room checks a
change (`checkYjsDocument`, shared): bytes Yjs cannot read, missing
structs, data the JSON does not show, a node, mark or attribute
`documentContentValidationSchema` refuses (only what
`getDocumentExtensions` enables, ProseMirror's parent/child rules, nesting
depth, 1 MiB serialized) and a link `getLinkHref` refuses (refused whole,
not stripped) are 422 `{ message: "Invalid document payload" }`
(`DocumentStateInvalidError`); a structure a merge could break (an empty
document) is repaired by addition. Then `sanitizeDocumentContent` rebuilds
the content (every link attribute but `href` dropped),
`getDocumentTitle` takes the title from the first heading, else
"Untitled", and one INSERT stores content, title, excerpt and the Y.Doc
as `collaboration_state`, so the room opens from the client's own structs
and never rebuilds them from the JSON. A new editor extension needs a
matching change to that schema, or documents that use it get 422.

Archive and Trash (ADR-0011; ticket archive-and-trash/01, its «Решения»).
`archived_at` and `trashed_at` are independent: a document is active while
both are null, archived while only `archived_at` is set, in Trash while
`trashed_at` is set, and a document archived and then trashed goes back
to the archive on restore. Neither changes `updated_at` or `version`.
`POST /documents/archive`, `/unarchive`, `/trash` and `/restore` (owner
only, behind `sessionPlugin`, body ≤ 4 KiB else 413 before it is read)
take `{ ids }` (`documentBulkValidationSchema`, `z.strictObject`: 1 to
`DocumentValidationRule.BULK_IDS_MAX` = 50 UUIDs, lowercased, none
twice; else 422 `{ message: "Invalid document ids" }`) and answer 204,
except `/trash`, which answers 200 `{ unpublishedIds }` (ADR-0029, decision 9;
"Web publishing storage and API" above). All or nothing, in one transaction: `findLifecycleForUpdate` reads the
ids the caller may read `FOR UPDATE OF documents` in id order, then
`updateLifecycle` runs one UPDATE scoped by owner. Any id with no row
(someone else's, missing, in Trash for a member) is 404 for the whole
request, then any the caller only is a member of 403 `{ message: "You do
not have permission to do this with the document" }`, then, for archive
and unarchive, any in Trash 409 `{ message: "Document is in Trash" }`
(`DocumentInTrashError`); nothing is written then. A repeat is a 204 that
writes nothing: the UPDATE skips rows already so (`archived_at is null`
for archive, `trashed_at is null` for trash, …), so a second trash keeps
the first `trashed_at` and never extends the 30 days
(`DOCUMENT_TRASH_RETENTION_DAYS`, shared). After a trash commits,
`DocumentService` calls `IDocumentLifecycleListener.onDocumentsTrashed`
with every requested id, repeats included (the room registry, handed over
by `documentService.setLifecycleListener` in the collaboration barrel),
and answers only once those rooms are closed and written — a room already
closing on its own or closed by a concurrent trash is awaited through
the registry's `closing` map —, so the stored content is final when the
204 comes (200 with `unpublishedIds`); a listener that throws after the
commit is logged and the answer stays as it was. Archive changes no access: an
archived document opens and is edited as before, by its members too,
and only leaves the default (`all`) lists of the owner and the members.
Delete forever (ticket
archive-and-trash/02, its «Решения») is `POST /documents/purge`, the
same body, limits, 204 and order of refusals (404, then 403), then any
document not in Trash 409 `{ message: "Document is not in Trash" }`
(`DocumentNotInTrashError`), nothing deleted; then one DELETE
(`deleteTrashed`: those ids, the owner's, `trashed_at is not null`) in
the same locked transaction. The share link and members go by cascade;
a repeat is 404 (no row). It tells no room: a document in Trash has none
(were one left open, its next write finds no row and closes with 4404).
The purge after `DOCUMENT_TRASH_RETENTION_DAYS` is `DocumentTrashPurger`
(`documents/libs/packages/trash-purger/`, built in the documents barrel
as `documentTrashPurger`; `TrashPurgeRule` in `documents/libs/constants/`:
`INTERVAL` 1 hour, `BATCH_SIZE` 100): `purgeExpired(now)` runs
`deleteTrashedBefore({ cutoff, limit })` — one transaction: `SELECT id …
WHERE trashed_at < cutoff ORDER BY trashed_at LIMIT 100 FOR UPDATE SKIP
LOCKED`, then `DELETE` of those ids with the same condition. A row a
user's restore or purge holds is left for the next run, so the purge
(locking in `trashed_at` order) never deadlocks with a request (locking
in id order). Not a single `DELETE … IN (SELECT … SKIP LOCKED LIMIT)`:
PostgreSQL may rerun that subquery, each rerun skipping the rows already
deleted, and the batch grows past its limit. Batches repeat until one
is short. `src/index.ts` starts it (a run at once, then one an hour after
each run ends, on an unref'd `setTimeout` chain, so runs never overlap;
every `start` and `stop` begins a new chain, and a run reschedules only
while its chain is current; ADR-0011, «Уточнение 2026-10-19»)
and stops it on SIGTERM and SIGINT; a failed run is logged
(`toSafeLogEntry`) and retried next hour; a success logs nothing. Under
`bun --hot` the module is evaluated again but `globalThis` stays: the
purger is kept under `Symbol.for("driftless.documentTrashPurger")`, and
`startTrashPurger` stops the previous evaluation's purger and starts the
new one on its schedule, so a reload adds no run; a previous purger
already stopped (only `shutDown` stops it) starts nothing, so a reload
during the 10 s shutdown purges nothing. Tests never run
`index.ts`, so nothing purges `driftless_test` on its own; the purge
tests use the real clock (a future `now` would purge other worktrees'
rows in Trash). The frontend's Documents
screen has Archive and Trash tabs (its `DocumentsTab` is every
`DocumentListScope`), and each row's "…" menu and the table's selection
bar archive, unarchive, trash, restore and purge (ticket
archive-and-trash/05). Deploy the
backend before the frontend: the frontend's response schemas require
`archivedAt` and `trashedAt`, and the list schemas `unfilteredTotal`
(ADR-0012, decision 4). The frontend sends the URL's filters, `sort` and
`q` (ticket document-filters/02) and sets `sort` from the sort menu and
the table's headings (03) and `q` from the sidebar's search (04);
Columns hides the table's columns by a cookie (05). The removal of the
shared-only scope and the rename to `all` (ADR-0013, decisions 6 and 8)
need no order: the frontend leaves the default scope out of its requests
and asked for the shared-only list no more since ticket
unified-documents-list/02.

Sharing (ADR-0008; `backend/src/packages/document-sharing/`: models,
repository, service, `DocumentSharingController` mounted under
`/documents` next to the documents controller, `ShareLinkController` under
`/share-links`; migration 0005). Two tables: `document_share_links`
(`document_id` primary key, one link per document; `token` stored as is,
not hashed, unique index, from `generate()` of the token package, so the
owner can copy the link again; `role`) and `document_members`
(`(document_id, user_id)` primary key, index `(user_id)` for the member
ids of the default list; `role`). A role is `viewer` or `editor` (`DocumentRole`,
shared), in the database `text` with a check constraint, not a pg enum.
Both tables cascade on document delete, members also on user delete. The
owner is never a member row. Owner-only routes, all behind
`sessionPlugin`, 404 without access and 403 `{ message }` for a member:
`GET /documents/:id/sharing` → `{ link: { token, role } | null, members:
[{ userId, email, role, directRole, space, joinedAt }] }` in join order
(`role` is the effective one; `directRole` the owner's or the link's, `null`
for a member who only has the space's role; `space: { id, name }` names the
document's space when the member's membership of it is a source of the role,
ticket spaces/05; the same fields come back from `PATCH`);
`PUT /documents/:id/share-link { role }` creates the link or changes its
role and keeps the token; `POST /documents/:id/share-link/regenerate` → a
new token, same role (no link: 404 `{ message: "Share link not found" }`);
`DELETE /documents/:id/share-link` → 204; `PATCH
/documents/:id/members/:userId { role }` → the member (not a member: 404
`{ message: "Member not found" }`); `DELETE /documents/:id/members/:userId`
→ 204, also when the user was not a member. The two `{ role }` bodies are
limited to 1 KiB (413 before the body is read). `POST
/share-links/:token/join` → `{ documentId, access }`: one `INSERT … SELECT
… ON CONFLICT DO UPDATE` adds the caller with the link's role or raises a
member's role to the higher of the two (a link never lowers a role); the
owner writes nothing and gets `access: "owner"`; an unknown, deleted or
replaced token is 404, and so is one not shaped like `generate()`'s output
(43 base64url characters), which never reaches the database, and one whose
document is in Trash (`trashed_at is null` in the `INSERT … SELECT` and in
`findLinkDocument`; for the owner too): the link and the members stay and
work again after restore. The owner's sharing routes on a document in
Trash are 404.
Deleting or regenerating a link stops new joins only: members keep access
until the owner removes them. `HttpCode.FORBIDDEN` (403) exists for these
answers.

Real-time editing (ADR-0010 and its «Уточнение 2026-10-06»;
`backend/src/packages/collaboration/`, ticket collaboration/01).
`documents.collaboration_state` (`bytea`, nullable, migration 0006; a
`customType` in `document.model.ts`, since drizzle-orm 0.45 has no bytea)
holds `Y.encodeStateAsUpdate` of the document's Y.Doc (written by `POST
/documents` and by the room; NULL only for documents saved before Yjs, until
their room's first write); document answers
and lists never select it (`documentColumns` in the repository). Three
layers: transport and access (the controllers, `CollaborationService`, the
Bun `websocket` handler), the room registry (`CollaborationRoomRegistry`,
one room per document in this process) and the protocol
(`ICollaborationProtocol` / `ICollaborationRoom`; only `YjsProtocol`
exists, an OT branch would add its own). Limits and timings live in
`libs/constants/collaboration-rule.constant.ts`. `POST
/documents/:id/collaboration-ticket { schemaVersion }` (behind
`sessionPlugin`, body ≤ 1 KiB: 413, bad body 422, no access 404 as
everywhere) → `{ ticket, expiresAt, access, userId }`
(`collaborationTicketResponseValidationSchema`; `userId` is the caller's,
the user the session behind the cookie belongs to, ADR-0014, «Уточнение
2026-10-27»; deploy the backend and the frontend together: the schema is
a `z.strictObject`, so a frontend from before refuses the extra field and
the new one refuses an answer without it): 32 random bytes from the
token package, kept in memory by SHA-256 with the user (and their full
name, for presence), document, session token hash, schema version and
the role it answered with, valid 30 s, single use, at most 20 live per
user (a 21st drops that user's oldest; `CollaborationTicketStore`).
`GET /collaboration/yjs/:documentId?ticket=` checks, before any upgrade,
that the process is not stopping (503), the `Origin` against
`FRONTEND_ORIGIN` (403), the protocol and id (404), the ticket — spent here
whatever follows —, its document and its session, re-read by hash (401),
and the access, re-read (404); then the route calls Bun's `server.upgrade`
itself (`context.env` is the server; hono/bun's `upgradeWebSocket` takes
no data type or headers) with typed `ws.data` holding the role from the
database. A schema version unlike the server's `getDocumentSchemaVersion()`
is upgraded and closed at once with 4426, so the client sees why, and so
is a role unlike the one the ticket answered with, with 4000 (the owner
changed it between the ticket and the upgrade; ticket collaboration/05);
a plain GET without upgrade headers is 426. `src/index.ts` exports `websocket`
(`collaborationWebsocket`: `maxPayloadLength` 2 MiB, Bun's backpressure
limit closes a slow reader, text frames closed with 1003, and per
connection 1000 messages / 4 MiB at once, 300 messages / 1 MiB a second,
else 4429) next to `fetch` and `port`; on SIGTERM and SIGINT the Trash
purger stops and
`collaborationRooms.shutDown()` stops new joins, writes every room and
closes its connections with 1012 before the process exits (10 s at most).
Access changes mid-session (ADR-0010, decision 10; ticket collaboration/05):
the registry implements `IDocumentAccessListener` (document-sharing) and
`ISessionRevocationListener` (sessions), handed over by setters in the
collaboration barrel (`documentSharingService.setAccessListener`,
`sessionService.setRevocationListener`), so neither package imports
collaboration. A member's new role (`updateMember`, or a join through a
link that raised it) closes that user's connections to the document whose
role differs with 4000, after `setRole` on the room; a removed member's
with 4403; a revoked session (`SessionService.revoke`, i.e. sign-out)
closes that session's connections everywhere with 4401, other sessions
stay; the owner's never close for a member change. Every minute while
connections are open (`sessionCheckInterval`, an unref'd timer) one query
(`SessionRepository.findValidTokenHashes`) closes those whose session
expired or is gone with 4401 (`collaborationRooms.checkSessions()`).
A change that lands between the upgrade's read of the role and Bun's
`open` finds no connection yet: the registry remembers each member's last
change for a minute (`<documentId>:<userId>`), the upgrade puts the time
it began reading into `ws.data.accessReadAt`, and `join` closes a
connection whose user's access changed after that time (4403 removed,
4000 another role). Both times are `performance.now()` (monotonic: a step
of the system clock back cannot hide a change); remembered changes are
dropped from the oldest end of the insertion-ordered map, the sweep
stopping at the first one still fresh. Deleting or regenerating the share link closes
nothing. A document moved to Trash (ADR-0011, decision 6) closes every
connection to its room, the owner's too, with 4410
(`DOCUMENT_TRASHED`; the registry implements `IDocumentLifecycleListener`,
`onDocumentsTrashed`), then the room writes its changes and is destroyed;
archive closes nothing. A connection whose upgrade read the access before
the trash and that joins after it opens a new room, whose read finds no
row, and is closed with 4404. A room keeps the close of the document's
previous room it must wait for from the moment it is created, not from
the `closing` map when it opens: a trash or `closeAll` while a room
opened would otherwise wait for itself.
The registry closes a user's 21st connection with 4429 and a connection
that sends more than 4 MiB while its room opens with 4413. The Yjs room
speaks y-websocket's messages (0 sync, 1 awareness, 3 awareness query) plus
4, an ack with the server's state vector after each accepted change, and
5, `COMMENTS`, server to client only (ADR-0019, decision 3; ticket
comments/03): `varUint 5`, `varString threadId`, `varUint version`, `varUint
flags` (bit 0: the thread is deleted), no text and no names, at most
`maxCommentNoticeBytes` = 64 (a longer one is not sent and is logged once per
room, lengths only). `announceComment(notice)` sends it to every open member,
viewers and the author of the change too, never a closed connection; the
registry (`IDocumentCommentListener`, handed over by
`documentCommentService.setChangeListener(collaborationRooms)`) passes a
change to the document's room only while it is open: no room, one still
opening or closed, held by a restore or detached by one gets nothing (the
clients read the list again at every sync). A type 5 from a client falls to
the room's `default` and is ignored; `COLLABORATION_PROTOCOL_VERSION` stays 2,
and a client without a handler for 5 only logs it (y-websocket) and goes on.
The room sends its sync step 1 on join and answers only the first sync step 1 of a
connection. Sync messages past 300 at once or 100 a second close the
connection with 4429. A viewer's sync step 2 or update that holds
anything the room lacks (`Y.snapshotContainsUpdate` against the room's
snapshot) is not applied and closes it with 4000 — the tab of an editor
lowered mid-session learns its role instead of waiting for acks; one with
nothing new (a viewer's step 2 carries the whole delete set back) is
ignored. A writer's updates sent before its first sync step 2 wait for it
(≤ 4 MiB, else 4413). Every other change goes to a trial copy of the
Y.Doc first (`checkYjsDocument`). Refused with 4422 (rules no merge of
valid edits breaks): updates waiting for missing structs or deletions,
root types other than `"default"`, keys on the fragment itself,
attributes on a Y.XmlText, JSON that fails
`documentContentValidationSchema` once repaired, a link `getLinkHref`
refuses; refused with 4413: a state past 4 MiB (deletions included; a
deletion that splits a run grows the state up to about six times the
update, and deleting a type deletes all its descendants, each a delete
range of its own, so the update's bytes are no estimate). The room keeps
an upper bound on its state: exact after each measurement, raised for
every accepted change and its repair by `getStateGrowthBound`
(`yjs-protocol/libs/helpers/`: 128 + 64 per update byte + 48 per range
of the trial transactions' `deleteSet`, derived in its comment from
Yjs's encoder); while the bound is within 4 MiB nothing is encoded, once
it might not be, the trial copy is encoded and measured exactly, and that
resets the bound (ticket collaboration-debt/04, corrected after the
review of PR #49). The content is sanitized when read (`getContent`, inside
the registry's write `try`), not per change. Repaired instead (rules a merge breaks: child counts, the
paragraph a list item or callout opens with, a cell's colwidth against
its colspan): shared `getDocumentContentRepairs` /
`repairDocumentContent` / `applyDocumentContentRepairs` only add — an
emptied list gets an empty item, a task list an unchecked task, a table a
row of one cell, a quote, callout, item, cell or the document an empty
paragraph — or drop the colwidth, as a server Y update sent to every
connection, the author included; they never delete what a client wrote.
A refused change is neither applied nor sent; the copy is rebuilt (about
10 ms per change on an 840 KB document). An accepted keystroke costs the
room about 0.6 ms on a 100 KB document, 5.5 ms on 1 MB and 8.5 ms on 3 MB
of state (`pnpm --filter @driftless/backend bench:collaboration-room`,
`backend/src/scripts/benchmark-collaboration-room.ts`, not part of `bun
test`; the table is in ticket collaboration-debt/04): one room keeps up
with 3 writers × 30 updates a second on 3 MB, not with 3 × 100 or 10 × 30
on 1 MB. Presence goes to every other
connection, not back to its author (≤ 64 KiB a message, else 4413; past
60 at once or 30 a second only the latest waits for the next token, the
rest are dropped; queries answered once per 5 s); an empty presence
message every 10 s keeps y-websocket's 30 s watchdog quiet. The room
vouches for presence (ADR-0010, decision 14; ticket collaboration/04):
a connection's first presence message with a state it may pin pins that
entry's client id — not a removal, not the room's own id, not an id
pinned for another user in the room's life (kept per id even after that
user leaves, so nobody takes it during their reconnect); another
connection of the same user takes it over —, every other entry is
dropped, a state that is not an object is dropped, an unreadable message
closes with 4422, `user` becomes `{ id, name: fullName, color:
getPresenceColor(id), avatarVersion }` (the version the ticket read, ticket
account/08) with the name cut to 100 UTF-16 units (an older
account's longer name),
and the clock is the room's own (one past the last it knew), so a new
connection of the same tab is seen at once. A leaving connection's state
is removed for everyone at once (`removeAwarenessStates`). Writes
(`saveCollaborationState`: state, `content` after
`sanitizeDocumentContent`, `title`, `excerpt`, `version + 1`,
`updated_at` = the room's last change, in one UPDATE) come 2 s after the
last change, at least every 10 s, at once when the last connection
leaves, and when the room closes 30 s later; awareness writes nothing; a
write that finds no row closes everyone with 4404; a failed one is logged
(`toSafeLogEntry`) and retried. A document with no state gets its Y.Doc
built from `content` (with an empty paragraph appended unless it ends with
one, Yjs client id from the converter version `SEED_CONVERTER_VERSION`,
the document and its version, so a rebuild gives the same structs; raise
the converter version with any change to that conversion) and nothing is
written until the first accepted change: that write is conditional on no
state and the version the room read, and any other write in between wins
(the room closes everyone with 4409 unwritten). One opening per document, so
simultaneous first connections build one Y.Doc; a first connection that
lost access is closed alone with 4404 and the next one opens the room; a
stored document that fails the check closes with 4400. A second protocol
for an open document would be closed with 4409. `GET /documents/:id`
answers with an open room's content, title and last change time while the
room holds a change not yet written (`ILiveDocumentSource`, connected by
the collaboration barrel through `documentService.setLiveDocumentSource`;
documents never import collaboration). Tests run a real `Bun.serve` on port 0
with y-websocket 3.1.0 clients (`collaboration.test.ts`), one room with
clients carried by hand (`collaboration-yjs-room.test.ts`) and the
registry with fake rooms (`collaboration-room-registry.test.ts`);
`afterEach` calls `collaborationRooms.closeAll()`.

On the frontend the token lives in one httpOnly cookie, `session` (`Secure`
outside development, `SameSite=Lax`, `expires` from the backend's
`session.expiresAt`). `frontend/src/libs/packages/session/` is the only code
that reads, sets or deletes it and the only code that adds
`Authorization: Bearer` to a backend request (`requestApiWithSession`); a 401
there redirects to the `/session-expired` route handler, which deletes the
cookie once the backend confirms the rejection and sends the user to
`/sign-in` (it keeps the user's local copies of unsent changes; only Sign
out deletes them, see "Sign out deletes the user's local copies"). `frontend/src/proxy.ts` (Next 16's name for middleware) redirects
by the access map `APP_ROUTE_ACCESS` next to `AppRoute`: signed-in users away
from `/sign-in` and `/sign-up` (to `/`), signed-out users away from `/`,
`/documents/:id`, `/documents/new` and `/share/:token` to
`/sign-in?next=<path and query>` (no `next` for bare `/`; a key there may hold
`:name` segments, each matching one path segment).

The return path `next` (ADR-0008, decision 2) is read in three places — the
`/sign-in` and `/sign-up` pages (from `searchParams`, passed to the form and
to the link between the two screens), the forms (which navigate there after
success, else to `/`) and `/session-expired` (which passes it on to
`/sign-in`; from its query, else from the `next` of a Referer that is a
`/session-expired` URL: after a server action's 401, Next 16's router puts
`/session-expired?next=…` into the address bar and fetches
`/session-expired?_rsc=…` without the query; a Referer naming any other
page gives no `next`; ticket collaboration-debt/01) — and each goes through
`getSafeNextPath`
(`frontend/src/libs/helpers/`): a string that starts with `/`, not `//` or
`/\`, with no control characters, else `null`. `getPathWithNext` builds the
`?next=` URLs with the same check. The sign-in and sign-up actions do not
navigate; the forms do. `requestApiWithSession(path, options, next)` puts
the calling page's path into both redirects (`/sign-in?next=`,
`/session-expired?next=`) so an expired cookie does not lose it; a live
session at `/session-expired` still goes to `/`. `/share/[token]`
(`frontend/src/_pages/share/`) is a server component that joins only when
the request's `Sec-Fetch-Site` is `same-origin` (the router's navigation,
e.g. back from sign-in) or `none` (a typed URL, a bookmark): it calls
`joinShareLink` (`frontend/src/packages/documents/api/`, not `cache()`d,
since the join writes) and redirects to `/documents/<documentId>`. For
`cross-site`, `same-site` or no header it renders an invitation ("You've
been invited to a document", "Open document"), whose form posts to the
server action `shareLinkJoinAction` (token bound with `.bind`, shape
checked in the action; Next's Origin check guards it): the session cookie
is `SameSite=Lax`, so joining on a cross-site GET would let any site make
a visitor a member of its document (refines ADR-0008 decision 3; the
ticket's «Решения»). A 404 renders "This link no longer works" with
status 200 and a link to `/`, other failures go to `app/error.tsx`.
`requestApi` (`frontend/src/libs/packages/api/`) returns unchecked JSON with the
HTTP status and never parses an empty body (204); callers validate the data
with the shared Zod schema. Details: `.claude/architecture.md` §5, "Route
groups, layouts and auth".

Sign-in answers an unknown email and a wrong password with the same 401 and
the same body (`UserValidationMessage.INVALID_CREDENTIALS`): `AuthService.signIn`
rejects both with the domain `InvalidCredentialsError`, and with no user it
still verifies the password against `DUMMY_PASSWORD_HASH`
(`backend/src/packages/auth/libs/constants/`), an argon2id hash with Bun's
default cost, so the response time does not reveal which emails exist. A route
that needs a signed-in user lists `sessionPlugin` (exported by the auth barrel,
built by `backend/src/libs/plugins/session/`) before its handler: it reads
`Authorization: Bearer <token>`, finds a valid session by the token's SHA-256
(`expires_at <= now` counts as expired) and puts the typed `user` and
`sessionToken` on the Hono context (`SessionEnv`). A missing or malformed
header and an unknown, revoked or expired token all get one 401
`{ message: "Authentication required" }` with `WWW-Authenticate: Bearer`.
`backend/src/packages/auth/auth.service.ts` creates the user and the session in
one transaction (`database.transaction(callback)`; repositories take the
executor it hands over as an optional last argument). Services know nothing
about HTTP: a taken email rejects with the domain `UserEmailTakenError`, and
the auth controller maps it to an `HttpError` 409 with
`UserValidationMessage.EMAIL_TAKEN`. Controllers and plugins throw `HttpError`
(`backend/src/libs/exceptions/`) for errors the client should see; its status
excludes codes without a body (204), and it may carry response headers. The
server application's `onError` answers them with `{ message }` and those
headers, lets Hono's
`HTTPException` through with its own status and body, and answers any other
error with a bare 500. Its log line holds only `toSafeLogEntry(error)` (error
name, SQLSTATE, constraint name): a Drizzle query error's message and params
carry the row being written, email and password hash included. `HttpCode`
lives in `backend/src/libs/enums/` and moves to `shared` once the frontend
needs it. The shared schemas reject control characters (U+0000–U+001F,
U+007F) in names and emails, and sign-up a full name over 100 characters
(`UserValidationRule.FULL_NAME_MAX_LENGTH`, "Full name must be at most
100 characters": presence sends the name in every message).

Workspace members are listed in `pnpm-workspace.yaml`. Always run
`pnpm install` from the repo root — never inside a package.

> **Read `.claude/architecture.md` before adding any new code.** It defines the
> folder conventions this project follows (`packages` vs `libs`, folder-named
> barrel files, backend layering, the `shared` contract package, file-naming
> suffixes), adapted from the Binary Studio Academy `simpleland` reference
> project. The tree below is the current scaffold, not the target shape.

## Commands (run from repo root)

| Command                                                        | What it does                                 |
| -------------------------------------------------------------- | -------------------------------------------- |
| `pnpm install`                                                 | Install all workspace deps                   |
| `pnpm lint`                                                    | Root ESLint `--fix`, then frontend lint      |
| `pnpm prettify`                                                | Prettier `--write` across the repo           |
| `pnpm --filter @driftless/backend dev`                         | Bun with hot reload → http://localhost:3001  |
| `pnpm --filter @driftless/frontend dev`                        | Next dev server → http://localhost:3000      |
| `pnpm --filter @driftless/frontend build`                      | Production Next build                        |
| `pnpm --filter @driftless/frontend lint`                       | Frontend-only `eslint-config-next` rules     |
| `pnpm --filter @driftless/shared build`                        | `tsc && tsc-alias` → `shared/build`          |
| `pnpm test`                                                    | vitest, then `bun test` for backend          |
| `pnpm typecheck`                                               | `tsc --noEmit` in every package              |
| `docker compose up -d`                                         | Start PostgreSQL (both databases)            |
| `pnpm --filter @driftless/backend test`                        | `bun test` against `driftless_test`          |
| `pnpm --filter @driftless/backend db:generate`                 | Generate a migration from `*.model.ts`       |
| `pnpm --filter @driftless/backend db:migrate`                  | Apply migrations to `DATABASE_URL`           |
| `pnpm --filter @driftless/backend db:backfill-excerpts`        | Fill `documents.excerpt` left `''` by 0004   |
| `pnpm --filter @driftless/backend db:backfill-search-text`     | Fill the search text, hash and vector (0013) |
| `pnpm --filter @driftless/backend bench:document-search-write` | Room write cost with the search columns      |
| `pnpm --filter @driftless/backend bench:collaboration-room`    | Load benchmark of one Yjs room (no DB)       |
| `pnpm --filter @driftless/backend bench:document-restore`      | History volume and restore time at limits    |
| `pnpm --filter @driftless/backend bench:full-text-search`      | Search at 100 000 rows, budgets of ADR-0018  |
| `pnpm --filter @driftless/backend bench:document-comments`     | Comments list, writes and notice cost        |
| `pnpm --filter @driftless/backend bench:spaces`                | Space join, move and room-write cost         |
| `pnpm --filter @driftless/backend bench:notifications`         | Unread-count and list cost at 500 rows       |
| `pnpm --filter @driftless/backend bench:document-export`       | Account export of 2000 documents, room write |
| `pnpm --filter @driftless/backend bench:document-diff`         | Diff of two 955 KB documents (no database)   |
| `pnpm e2e:history`                                             | Two-browser history/restore run (Playwright) |
| `pnpm e2e:version-diff`                                        | Owner and viewer version comparison + timing |
| `pnpm e2e:comments`                                            | Owner and viewer comments run (Playwright)   |
| `pnpm e2e:full-text-search`                                    | Owner and viewer search run (Playwright)     |
| `pnpm e2e:spaces`                                              | Owner and member spaces run (Playwright)     |
| `pnpm e2e:notifications`                                       | Owner and viewer bell run (Playwright)       |
| `pnpm e2e:attachments`                                         | Owner and viewer files run (Playwright)      |
| `pnpm e2e:account`                                             | Reset, rename, photo, deletion (Playwright)  |
| `pnpm e2e:google-sign-in`                                      | Google sign-in, link, settings (Playwright)  |
| `pnpm e2e:export-import`                                       | Export, print, import, limits (Playwright)   |
| `pnpm e2e:dark-theme`                                          | Both themes, contrast walk, first frame      |
| `pnpm e2e:web-publishing`                                      | Publish, guest page, update, Trash (Playwright) |

`bun test` preloads `backend/bun-test.setup.ts`: it replaces `DATABASE_URL` with
`TEST_DATABASE_URL` (the name must end in `_test`) and migrates that database,
so backend tests need `docker compose up -d` and never touch the working
database. The preload only runs when `bun test` starts in `backend/` (where
`bunfig.toml` lives); as a second guard, the `database` barrel refuses to
connect under `NODE_ENV=test` unless the database name ends in `_test`. Do not
run a bare `bun test` from the repo root — it would pick up the vitest files of
`shared` and `frontend`.

Migrations live in `backend/drizzle/` and come only from `db:generate`; they
are committed. `drizzle-kit` executes `backend/drizzle.config.ts` and every
`*.model.ts` in Node, not Bun: those files must not import the `config`
package, the `database` barrel or a domain barrel such as `users.ts` (all read
`Bun.env`). A model that references another table imports that model file
directly (`../users/user.model`). The `~/` alias does resolve under
`drizzle-kit`. `drizzle.config.ts` loads `backend/.env` itself.

Every backend test deletes the users it made with `deleteTestUsers(ids)` (or
`deleteTestUsersByEmail`) from `~/libs/test-helpers/test-helpers`, never with a
bare `delete(userModel)`: the helper first waits for the notification writes the
test started (`notificationProducer.settled()`) and repeats a delete that Postgres
cancelled as a deadlock victim (SQLSTATE `40P01`) up to three times. The preload
also sets `log_lock_waits = on` on the test database (`ALTER DATABASE`, under the
migration lock), so a lock wait longer than a second is named in the Postgres log.
`driftless_test` is one database shared by every worktree. Backend tests that
write to it delete only the rows they created (random emails, cleanup by id in
`afterEach`) rather than truncating tables, and the preload takes a Postgres
advisory lock around `migrate`, so two runs of the **same** migrations can
overlap. The `DocumentTrashPurger` tests, whose purge deletes every expired
document and not only their own, hold another advisory lock (key 5005002)
from each test's start to its cleanup, so two runs take turns there. That
isolates rows, not the schema: branches with different
migrations must not run backend tests at the same time. The first run applies
its migrations and drizzle then skips any migration whose `when` is older than
the last one applied, so the other branch's migration may never run on
`driftless_test`.

The backend listens on **3001** (`PORT` overrides it), the frontend on **3000**,
so both run side by side. The frontend reaches the backend through
`API_BASE_URL` (see `frontend/.env.example`), read server-side only — server
actions call the API, so the URL never reaches the browser and there is no CORS
setup. The browser opens one websocket itself, the collaboration endpoint at
`COLLABORATION_URL` (default `ws://localhost:3001`), handed over with each
ticket.

The backend has no compile step — Bun executes `.ts` directly and its tsconfig
is `noEmit`. To type-check it, run `tsc --noEmit -p backend`.

## Architecture notes

### Cross-package imports go through path aliases, not package entrypoints

`@driftless/shared` has **no `main`/`exports` field**, so
`import { X } from "@driftless/shared"` does not resolve even though both
packages declare it as a `workspace:*` dependency. Cross-package code is
imported via the `@shared/*` tsconfig path alias, which points at
`../shared/src/*` — i.e. TypeScript **source**, compiled by each consumer's
own toolchain (Bun for backend, the Next compiler for frontend). The
`shared` build output in `shared/build` is therefore not currently consumed by
anything. If you need a real package entrypoint, add `exports` to
`shared/package.json` rather than deepening the alias.

### Path aliases (per package)

| Alias       | backend           | frontend          | shared    |
| ----------- | ----------------- | ----------------- | --------- |
| `~/*`       | `./src/*`         | `./src/*`         | `./src/*` |
| `@shared/*` | `../shared/src/*` | `../shared/src/*` | `./src/*` |
| `@assets/*` | —                 | `./public/*`      | —         |

The frontend's App Router lives at `frontend/src/app/`, next to
`frontend/src/_pages/`, `libs/` and `packages/` (`.claude/architecture.md` §5).

### TypeScript

- Every package's `tsconfig.json` extends the root one, which holds only the
  strict baseline: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`.
- `moduleResolution: "bundler"`, **no `baseUrl`** — `paths` resolve relative to
  each `tsconfig.json`.
- Backend is Bun-native: `types: ["bun"]`, `verbatimModuleSyntax`,
  `allowImportingTsExtensions`, JSX via `hono/jsx`.

### Frontend styling

Tailwind CSS v4 through `@tailwindcss/postcss` — there is **no
`tailwind.config`**. Theme tokens are declared CSS-first in
`frontend/src/app/globals.css` via `@import "tailwindcss"` and an `@theme inline`
block, wired to the shadcn token set (neutral base, `--radius: 0.5rem`) and to
`--font-sans`, which `src/app/layout.tsx` binds to Instrument Sans via
`next/font` (`--font-serif` is Source Serif 4, `--font-mono` Geist Mono, for
code in documents). Beyond the shadcn set it adds
`foreground-700`, `foreground-600` (text) and
`foreground-400` (icons only: 2.6:1 on white is too faint for text) and
`foreground-300` (fills and faint icons of disabled controls), named by
neutral-scale step, plus the avatar fills `avatar-medium` and `avatar-light`
and `row-selected` (an opaque selected-row fill, so avatar rings can match
it), the highlight palette `highlight-yellow`, `-green`, `-blue`,
`-red`, `-purple` (ADR-0009), the presence palette `presence-<key>`
for each `PRESENCE_COLORS` key (a caret, its name label and an avatar,
with `presence-foreground`, white, on it: 5.02:1 or more) plus the
selection tints `--presence-<key>-selection` (used as `var()`), and the document callout's fills and frames
`callout-info`, `callout-info-border`, `callout-warning`,
`callout-warning-border`, and the code block's syntax colours
`--code-keyword`, `-string`, `-comment`, `-constant`, `-title`,
`-built-in`, `-tag`, `-addition`, `-deletion` (used as `var()` in
`.document-content`, not as utilities), and a document's colour on the
Documents screen's Recent strip, `document-<key>` (the letter) and
`document-<key>-tint` (the band and the letter's square) for each
`DOCUMENT_COLORS` key, own tokens with the presence palette's values
(letter on its tint 4.52:1 or more, the figures in `globals.css`).
Use a token before a hex.

**Dark theme** (ADR-0028; tickets dark-theme/02-06). The theme is
the device's choice, never the account's: `localStorage` key `driftless-theme`,
`light`, `dark` or no key, which is **System** and the default: the theme
follows `prefers-color-scheme`. `getThemeScript` (`libs/helpers/get-theme-script.helper.ts`)
builds an inline script that `layout.tsx` puts first in `<head>` (so it is also
in the prerendered `/offline-shell`, which stays `○`): `dark` and `light` are
explicit, anything else (no key, `system`, junk, a throwing storage) asks
`matchMedia("(prefers-color-scheme: dark)")`; a dark result adds the class
`dark` and `color-scheme: dark` to `<html>`. Because the `meta
name="theme-color"` tags are not parsed yet when the script runs, it rewrites
their `content` (`#161616` dark, `#ffffff` for an explicit light) after
`DOMContentLoaded`; `viewport.themeColor` has two entries by
`prefers-color-scheme` and `manifest.ts` stays white. `<html>` has
`suppressHydrationWarning`. The store (`libs/packages/theme/`,
`useSyncExternalStore`, server snapshot `null`) offers `useThemeChoice`
(`system` / `light` / `dark`), `useResolvedTheme` (System resolved to the OS's;
`ui/sonner.tsx` reads it) and `setThemeChoice`, which writes the key (System
removes it), toggles `dark`, `color-scheme` and the `theme-color` tags, and
switches every transition off for one frame (a `<style>` removed after two
animation frames, ADR-0028, decision 5); while subscribed it also follows the
OS's `change` in System and the `storage` event of other tabs. The switch is
`/settings`' "Appearance" section (`AppearanceSection`, a `RadioGroup`
System / Light / Dark before "Export all documents") and the user menu's "Theme"
submenu (above "Make available offline"); before hydration no option is
checked. `next-themes` is not a dependency. `.dark` in `globals.css` holds the
dark values of the shadcn set, `foreground-700/600/400/300`, `avatar-*` and
`row-selected` on a ground of oklch(0.2) (the document palettes have dark values
under `.dark` with the same keys, ticket dark-theme/03: muted fills under
light text for highlights, diff, comment anchor and callouts, Tailwind 400/300
steps with a dark `--presence-foreground` for carets and document letters,
900 steps for presence selections and tints, GitHub dark for code,
`--table-border` oklch(0.58); `--image-backing`, white in both themes, sits
under a document's `img` in the editor and the static render alike, since a
transparent PNG would vanish on the dark page; the pairs, the 60% comment
anchor over each ground and the pairwise distance of the eight presence
colours are in `theme-contrast.test.ts`; print puts the light values back);
`:root` has `color-scheme: light`, and
`@media print` puts the light values of every token `.dark` sets back, under
`.dark` too, so paper is light in any theme. The `dark:` variants of `ui/` that
the ADR found below the WCAG thresholds use `/70` rings and borders and `/15`
destructive fills. The light `--muted-foreground` is oklch(0.545) (4.54:1 on
`muted`). `frontend/src/app/theme-contrast.test.ts` is the one contrast test
of both themes (one parser of `:root` and `.dark`, one WCAG 2 luminance, one
list of pairs with thresholds; it replaced `access-contrast.test.ts` and
`document-colors.test.ts`).

Colours outside tokens (ticket dark-theme/04). The sign-up strip's avatars are
`bg-primary`, `bg-avatar-medium` and `bg-avatar-mid` with `text-primary-foreground`
/ `text-avatar-mid-foreground` (new tokens `--avatar-mid` and
`--avatar-mid-foreground`, light 0.62 / 0.205, dark 0.6 / 0.15): each circle is
3:1 or more on the strip's `--muted` and each pair of initials 4.5:1 or more, in
both themes (`theme-contrast.test.ts`, pairs and the figures of the three
circles). The dimming behind `Dialog`, `Sheet` and `AlertDialog` is `bg-overlay`
(`--overlay`, black at 10% light and 60% dark) and the hover shadow of a
document tile and of a Recent tile `var(--shadow-color)` (black at 7% light,
45% dark); both are repeated in `@media print`. `ui/sonner.tsx` takes its theme
from `useThemeChoice` (it had `next-themes`, which the app has no provider for
and which always said "system"). `frontend/src/app/color-literals.test.ts` scans
`frontend/src` (not `ui/`, tests or `globals.css`, comments skipped) and fails
on a hex, `rgb(`, `rgba(`, `hsl(`, `oklch(`, a Tailwind palette class
(`bg-white`, `text-black`, `bg-zinc-500`) or an arbitrary colour (`bg-[#…]`);
exactly five files are allowed: `google-button.tsx` (the Google logo),
`document-collaboration-caret.extension.ts`, `app/manifest.ts`, `app/layout.tsx`
(`viewport.themeColor`) and `get-theme-script.helper.ts` (the `theme-color`
value). Offline screens, the error and 404 pages used tokens only and needed no
change; forced colours use system colours in either theme. Exports carry no
theme: the HTML export has its own light inline `<style>`, and the print page
is light on paper through `@media print`.

Verification of the dark theme (ticket dark-theme/06). `pnpm e2e:dark-theme`
(Playwright, `e2e/dark-theme/`, not part of `pnpm test`, the gate or CI;
ports 3100/3101 as `e2e:history` (`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`),
plus `E2E_TLS_PORT`, 3103; backend in strict mode, `driftless_test` migrated
first, users `e2e-dark-theme-<tag>-`, deleted at the end by
`backend/src/scripts/e2e-dark-theme-database.ts`; screenshots and
`contrast.log` in `e2e/dark-theme/results/`, git-ignored) runs against a
**production build** (`next build`, then `next start`): `next dev` loads chunks
the offline shell does not name and reloads in a loop with no network, and a
production build takes only a `wss:` `COLLABORATION_URL`, so `tls-relay.ts`
puts a certificate made for the run in front of the backend's websocket (the
contexts ignore certificate errors). It opens every screen three ways: System
with a light OS, System with a dark OS, and "Dark" chosen in "Appearance" on a
light OS: `/sign-in`, `/sign-up`, Documents (cards with Recent, table), the
editor (five highlights, both callouts, code, a table, a second participant's
caret and selection, a comment anchor and a mention in the panel), the Share
dialog, the history panel and the Changes view, `/settings`, the bell, the
print page in `print` media (its paper must be light), the offline list and
the offline document through the service worker (`context.setOffline`), and
the editor in forced colours on a dark OS. On each it runs the contrast walk
(`contrast.ts`, in the page): every visible text node (`checkVisibility`, in
the viewport, not clipped by a scroll area and not under a painted box at its
centre: `elementsFromPoint`, where a layer with no background, such as a tile
link's transparent `::after`, does not count; the cards' excerpt and edit time
and a Recent tile's edit time must be among the measured nodes), its computed
colour against the first opaque background up its ancestors with the
translucent ones over it composited (oklch / oklab / `color()` converted
exactly), the WCAG 2 ratio against 4.5:1, or 3:1 for 24px or 18.66px bold;
text in a disabled control and a separator glyph inside `aria-hidden` (the
breadcrumb's "/") are exempt, text over a background image is counted apart.
Any node below its threshold fails the run with its list, and so does a
console error that names hydration. The first frame is checked on `/` and
`/offline-shell` with the page's JavaScript held back (`/_next/static/**.js`
never answered): `<html>` already has (or lacks) `dark` and `color-scheme`.
The light `--destructive` is oklch(0.52 0.21 27.325) since this run, darker
than shadcn's: the destructive button's text on its own 10% fill was 3.99:1.

UI is built from **shadcn/ui** components wherever one exists — add the
primitive with the CLI rather than hand-rolling buttons, dialogs, selects and
the like. Installed (`radix-nova` preset, neutral base) into
`frontend/src/libs/components/ui/`, re-exported from `ui/ui.ts`; config in
`frontend/components.json`. See `.claude/architecture.md` §5.

### Document editor (Tiptap)

The body of `/documents/[id]` is a **Tiptap v3** editor over ProseMirror
(ADR-0006): `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`,
`@tiptap/extension-list` (checklist), `@tiptap/extension-link` (extended as
`DocumentLink`), `@tiptap/extensions` (its `Placeholder`: the "Untitled" and
"Start writing" hints), `@tiptap/static-renderer` (the server-rendered
text before the editor mounts), `@tiptap/suggestion` (the "/" menu) and
`@tiptap/extension-code-block-lowlight` (the code block, with `lowlight`
3.3.0 and `highlight.js` 11.11.2, a direct dependency because its grammars
are imported by path) and `@tiptap/extension-table` (tables, on
`prosemirror-tables`), all in `frontend` only and pinned to one
version — Tiptap releases every package together, so upgrade them together.
The live editing (ADR-0010, decision 1) adds, pinned the same way: `yjs`
13.6.33, `y-protocols` 1.0.7, `y-websocket` 3.1.0 (only its client
`WebsocketProvider`), `@tiptap/y-tiptap` 3.0.9,
`@tiptap/extension-collaboration` 3.31.3,
`@tiptap/extension-collaboration-caret` 3.31.3 and `lib0` 0.2.119 (imported for
`lib0/decoding`); `yjs` is one version in all three packages. It lives in `frontend/src/_pages/document-editor/`. On `/documents/[id]`,
`DocumentWorkspace` is the editing client component, wrapped by
`CollaborativeDocumentWorkspace` for the live editing (toolbar, text, word count share
one editor, created with `immediatelyRender: false`; until it exists the text is
`StaticDocumentContent`, the same JSON rendered by `@tiptap/static-renderer`
into the same styles, so the server HTML has the text and nothing shifts:
an empty line, or one ending in a line break, carries the
`<br class="ProseMirror-trailingBreak">` ProseMirror adds, and the workspace
hands both the static HTML and the editor the document with the empty last
paragraph StarterKit's `TrailingNode` keeps after a final divider, callout,
table, code block, list or heading (`addTrailingParagraph`), so neither the
mount nor the first click adds a line, and that click is no edit to save);
the keyed collaborative workspace preserves the reader's latest scroll offset
when first sync replaces the pending workspace, and a different document starts
with its own offset.
the extension list is
`libs/extensions/get-document-extensions.ts`; the content is the document's
Tiptap JSON from `GET /documents/:id` (`getDocument`,
`frontend/src/packages/documents/api/`, `cache()`d, `null` on 404 →
`notFound()`), and "Edited … ago", "Created …" and the sidebar's date come
from its dates (`getDocumentLabels`, on `getRelativeTimeLabel` in
`frontend/src/libs/helpers/`, which the Documents lists use too). Those
labels are computed in **UTC**, not the reader's time zone: the server draws
them without knowing it, and the browser must draw the same text. Past a
day they count UTC calendar days ("yesterday" is the previous date, 47 hours
ago is "2 days ago"). A document edited at 00:30 in Kyiv
(21:30 UTC the day before) reads as the day before. Weekly plan's JSON
(`weekly-plan-content.constant.ts`) survives only as a template. Content
styles are
the `.document-content` rules in `globals.css` (no
`@tailwindcss/typography`).

`/documents/new` (a static segment, so App Router matches it before `[id]`)
runs the same `DocumentWorkspace` and has more client components:
`DraftDocumentProvider` (a context around the whole page holding the draft's
title), `NewDocumentWorkspace` (the workspace on `NEW_DOCUMENT`, an empty
title and paragraph, with the caret in the title, the design's own spacing
and `EmptyDocumentState` under the text), and `DraftDocumentTitle`, which
the server-rendered breadcrumb and the sidebar's Recent item embed to show
the title as it is typed. While the text is blank (`isDocumentBlank`) the
templates (`DOCUMENT_TEMPLATES`, Tiptap JSON loaded with `setContent`, never
HTML) and the invite note show and the toolbar is inert and grey.
`BlankDocumentTitle` turns a blank document's first line back into a title
(after select-all and delete). `DocumentTitleEnter`: Enter at the start of a
non-empty title adds the empty line under it and moves the caret there
(ProseMirror's own Enter would put the line above, and the title would stop
being the first line); a selection starting there is deleted as a range
first (`tr.delete`, which keeps the title node; the rest of the last line
joins it); in the middle or at the end it works as usual.
`DocumentTitleDelete` applies the same range deletion to Backspace, Delete
and cut of such a selection (ProseMirror's `deleteSelection` removed the
title with the blocks the range touched); the caret stays at the title's
start. Only local input is replaced: the delete keys (and their
Mod/Shift/macOS variants) are its own shortcuts above the core keymap, and
cut is swapped in Tiptap's `dispatchTransaction` only for ProseMirror's
`uiEvent: "cut"` transaction. Undo, redo, transactions with other meta (a
collaboration plugin's) and a `deleteSelection` command pass untouched. "New document" links carry a fresh
`?draft=<uuid>` (`getNewDocumentPath`, drawn by the server-rendered sidebar)
and the page keys `DraftDocumentProvider` by it, so a click on a draft's own
page starts a new draft: a same-URL navigation would keep the client state.

Links accept only `http:`, `https:` and `mailto:`
(`getLinkHref` from `@shared/index`, which strips control characters before
reading the scheme; the backend runs the same function before a save),
both in the toolbar field and in `DocumentLink`, whose `target` and `rel` are
fixed whatever pasted HTML says. The
toolbar is Radix `Toolbar` (roving tabindex; shadcn has no toolbar).
Its block-type trigger reserves the widest choice in the current font, so
pending-to-live labels and subsequent block-type choices do not move the tools
beside it; the hidden sizing labels are excluded from its accessible name.
Until the editor exists (and while a new document is blank) the trigger names
the block the caret will land in (`getStartBlockType`, `libs/helpers/`:
ProseMirror's first cursor position, read off the static JSON), not
"Paragraph", so a document that starts with its title reads "Heading 1" from
the server's HTML on and the label does not change at mount.
Inserting blocks (ADR-0009, decision 6; ticket rich-text/01, its
«Решения»). `DOCUMENT_INSERT_ITEMS` (`libs/constants/`, `as const`: `id`,
`label`, `keywords`, `icon` — an `Icon` name — and `command(chain)`, which
adds the change to a Tiptap command chain) is the one place a new block is
added: an entry there shows both in the "/" menu and in the toolbar's
"Insert" menu. `command` takes a chain, not the editor, so the same function
runs the change (`runInsertItem`, which first deletes the typed "/query")
and asks `editor.can()` whether it applies at the caret (`getInsertItems`,
`canInsertItem`). The "/" menu is the `SlashMenu` extension
(`libs/extensions/slash-menu.extension.ts`, on `Suggestion`) plus the
`SlashMenu` component (`libs/components/slash-menu/`): "/" at the start of
a line or after a space opens it, not in a code block and not in the title
(the first line while it is a heading); the typed text filters the entries
by the start of a word of the label or of a keyword; entries whose command
`editor.can()` refuses are left out; the arrows move the choice around the
ends, Enter applies it (with "No results" Enter breaks the line as usual),
Escape, a click outside or focus leaving the text closes the menu and keeps
"/query" as text. The extension keeps the menu's state in a small store per
editor (`getSlashMenuStore`), which the component reads with
`useSyncExternalStore`; the component is a shadcn `Popover` on a virtual
anchor at the "/" that never takes focus. Accessibility: `role="listbox"` of
`role="option"` entries; while the menu is open the text field gets
`aria-controls`, `aria-activedescendant` and `aria-autocomplete="list"`
and keeps `role="textbox"`; the number of entries is read from an
`aria-live="polite"` region. `getDocumentExtensions(editedLabel, {
isEditable })` adds `SlashMenu` only for an editable document (a viewer's
editor has no menu; the schema is the same either way). The toolbar's
"Insert" (`InsertMenu`, a shadcn `DropdownMenu` like the block-type menu)
lists every entry, disables those that do not apply, puts the caret back in
the text after a choice and is `aria-disabled` while there is no editor,
while the new document is blank and while the caret is in the title (with a
`title` saying why; `isInDocumentTitle` in `libs/helpers/` is the one title
rule for both menus). A press anywhere in the "/" list keeps focus in the
text; with no entries the arrows and Enter go to the editor; the list hides
while the "/" is scrolled out of the column (`hideWhenDetached`).

`DocumentOrderedList` replaces StarterKit's numbered list so a pasted
`<ol start="x">` or `<ol type="disc">` becomes start 1 / no type instead of
`NaN` / `"disc"`, which the backend would refuse.

Highlight and alignment (ADR-0009, decisions 3 and 4; ticket rich-text/03,
its «Решения»). `@tiptap/extension-highlight` (extended as
`DocumentHighlight`) and `@tiptap/extension-text-align` (extended as
`DocumentTextAlign`, on `paragraph` and `heading`) are pinned with the other
Tiptap packages. **A colour is stored only as a palette key**:
`highlight.attrs.color` is one of `HIGHLIGHT_COLORS` (shared: `yellow`,
`green`, `blue`, `red`, `purple`), never hex or CSS. `DocumentHighlight`
renders `<mark data-color="<key>">` with no inline style and reads a
colour from HTML only as a key in `data-color` (any other colour, a
`style` background included, becomes `yellow`, as do `==text==` and
Mod-Shift-H; `setHighlight` / `toggleHighlight` bring any colour to a key
the same way); `globals.css` paints `mark[data-color]` in
`.document-content` from the tokens `--highlight-<key>` (each ≥ 13:1 for
the body text, ≥ 5.68:1 for `foreground-600`, which a done checklist
item's highlighted text takes instead of `muted-foreground`; the figures
are in the comment; forced colours use `Mark` / `MarkText`). `textAlign`
is one of `TEXT_ALIGNMENTS` (shared) or `null`; a pasted `justify` or
other value is no alignment. The default is not stored (ADR-0009, note
of 2026-09-30): `sanitizeDocumentContent` keeps `center` and `right` and
drops `left` and `null`, so a paragraph without alignment is stored with
no `attrs` (as before), a heading with `{ level }` only, and a document
nobody aligned is byte-identical to its old form. The editor never holds
`left` either: `DocumentTextAlign` reads `text-align: left` as `null`,
has no `left` among its alignments, and Mod-Shift-L unsets. Every
paragraph goes through `sanitizeParagraph`, in lists, checklists,
quotes and callouts too. The toolbar has "Highlight" (`HighlightMenu`, a
`DropdownMenu`: five colours by name, the current one checked, "Remove
highlight", enabled while any selected text is highlighted; `aria-pressed`
while the text under the caret is highlighted, named "Highlight: <colour>"
then) and "Align left / center / right" (`aria-pressed` when every text
block in the selection has that alignment, `null` counting as left; none
when they differ; "Align left" unsets the attribute). The toolbar scrolls
sideways when the window is narrower than its controls (about 850px).
`StaticDocumentContent` puts `style="text-align: …"` on aligned
paragraphs and headings, as TextAlign does; a viewer sees both, read-only.

Divider and callout (ADR-0009; ticket rich-text/02, its «Решения»). The
divider is StarterKit's `horizontalRule` (`<hr>`, no attributes; the
`---` input rule works). The callout is our `Callout` node
(`libs/extensions/callout.extension.ts`): `<aside data-type="callout"
role="note" data-variant="info|warning" aria-label="Info|Warning">`,
content `paragraph (paragraph | bulletList | orderedList | taskList)*`,
`defining`; a pasted or loaded `aside` with any other `data-variant`
becomes `info`, one that opens with a list gets an empty paragraph first,
and a nested one gives its blocks to the outer one (`getContent` of the
parse rule). A divider never goes into a callout or a checklist item
(`isDividerAllowed`, `libs/helpers/`): the "Divider" entry does not apply
there, and `DividerInputGuard` (an extension above the divider's
priority) keeps `---`, `—-`, `___ ` and `*** ` typed there as text. The
callout's left bar and the variant icon (a CSS `::before` mask in the
padding, not content) are 3:1 or more against the page and the fill;
forced colours show a frame and a dashed bar for a warning. `setCallout(chain,
variant)` wraps the selected blocks in a callout, or inside one changes
its variant; it applies nowhere a callout cannot start (a heading, a
checklist item). `setCallout` lives in `libs/helpers/`, not in the
extension: the editor page, a server component, imports the constants
barrel, and `@tiptap/react` is a `"use client"` module whose values are
client references on the server, so `DOCUMENT_INSERT_ITEMS` must not load
the extension (a test mocks `@tiptap/react` empty and imports the
barrel). On an empty line right inside a callout, Enter on the last line
leaves it and Backspace on the only line removes it (both ProseMirror's
own behaviour); Enter on a higher empty line only adds a line, our one
key handler, instead of ProseMirror splitting the callout. The divider
and the callout are `DOCUMENT_INSERT_ITEMS` entries ("Divider", "Info
callout", "Warning callout"), so both menus offer them. In shared they are
`DocumentNodeType.HORIZONTAL_RULE` / `CALLOUT` and `CALLOUT_VARIANTS`
(`as const`, `DocumentCalloutVariant` derived from it); the content
schema accepts `horizontalRule` with no `attrs` and `callout` with
optional `attrs.variant` from that list, `sanitizeDocumentContent`
writes `variant: "info"` when it is missing, the excerpt reads a
callout's text like a quote's and skips the divider, and
`getDocumentTitle` walks blocks through an exhaustive `switch`
(a heading in a list inside a callout counts). The static render draws
both through their `renderHTML`; the colours are the theme tokens
`callout-info`, `callout-info-border`, `callout-warning`,
`callout-warning-border`.

Code (ADR-0009, decisions 1, 3, 5 and 8; ticket rich-text/04, its
«Решения»). Code in a line of text is StarterKit's `code` mark (the
toolbar's "Code" button, Mod-E, `` `text` ``); ProseMirror keeps no other
mark next to it, so `sanitizeDocumentContent` stores such a text with
`code` alone. The code block is `DocumentCodeBlock`
(`libs/extensions/document-code-block.extension.ts`, on
`CodeBlockLowlight`; StarterKit's `codeBlock` stays off). **Its language
is one of `CODE_BLOCK_LANGUAGES`** (shared: `plaintext`, `bash`, `css`,
`diff`, `go`, `html`, `java`, `javascript`, `json`, `markdown`, `python`,
`rust`, `sql`, `typescript`, `yaml`; `CodeBlockLanguage` derived from it)
and is stored explicitly, `plaintext` for the default: unlike alignment,
the default is written out (the ticket's decision 1). In the editor
`getCodeBlockLanguage` (`libs/helpers/`) brings any language to the list —
the name in any case, a common alias (`js`, `ts`, `py`, `sh`, `yml`, VS
Code's `typescriptreact`, `shellscript`, …) or
`plaintext` — in `parseHTML` (a `language-*` class on the `<code>` or the
`<pre>`) and after every transaction (three backticks and a language name
typed at the start of a line, a VS Code paste,
`setCodeBlock({ language })`). `createLowlight` registers exactly those
fifteen grammars from `highlight.js/lib/languages/` (`html` is
highlight.js's `xml`; `satisfies Record<CodeBlockLanguage, LanguageFn>`),
never `common` or `all`, so nothing is guessed. The node view
(`CodeBlockView`, `libs/components/code-block-view/`, a React node view)
draws a strip of fixed height over the code: a shadcn `Select` ("Code
language: <name>", names in `CODE_BLOCK_LANGUAGE_LABELS`) while the editor
is editable, the language's name as text for a viewer; events inside the
strip are not ProseMirror's (`stopEvent`), and after a choice or Escape
focus goes back to the code. Only the picker of the block holding the caret
is in the tab order; Alt+F10 in the code focuses it
(`CODE_BLOCK_LANGUAGE_SHORTCUT`); the editable `<pre>` is out of the tab
order, a reader's `<pre>` is a focusable `role="region"` named "Code,
<language>"; code is `spellcheck="false"` and `translate="no"`. Tab in a
code block leaves the editor (no tab indentation, no focus trap). The
toolbar's mark buttons, Highlight and Link are `aria-disabled` where
`editor.can().toggleMark` refuses (inside a code block), and the
block-type menu has "Code block". The language is normalized only in the
ranges a transaction changed; Tiptap's lowlight plugin still re-highlights
every code block on each change inside one (a known cost on huge blocks). `StaticDocumentContent` draws the same
wrapper, strip and `pre > code.language-… > span` (plus ProseMirror's
trailing `<br>` for an empty block or one ending in a line break), without
colours: highlighting is editor decorations and changes only colour, so
nothing moves at mount. `white-space: pre` is inline on the `<pre>`:
Tiptap's own `.ProseMirror pre { white-space: pre-wrap }` is outside any
cascade layer and would beat `globals.css`. The shared schema accepts
`codeBlock` with optional `attrs.language` (list or `null`) and text
without marks (`codeTextNode`; no `hardBreak`), anywhere a block may stand
except a callout and a checklist item; `sanitizeDocumentContent` keeps the
text verbatim (no `sanitizeParagraph`), the excerpt skips a code block
whole and reads code in a line as text. "Code block" is a
`DOCUMENT_INSERT_ITEMS` entry (`setCodeBlock`, not applicable in a code
block, callout, checklist item or a list item's first line); "/" never
opens inside a code block. `isDocumentBlank` counts only empty paragraphs
and headings, so an empty code block ends a new document's blank state.

Tables (ADR-0009, decisions 1, 3, 7, 8 and 9; ticket rich-text/05, its
«Решения»). Four nodes, `table` → `tableRow` → `tableHeader` | `tableCell`
(`libs/extensions/document-table.extension.ts`: `DocumentTable`,
`DocumentTableRow`, `DocumentTableHeader`, `DocumentTableCell`, on Tiptap's).
**A cell holds paragraphs only** (`paragraph+`): no heading, list, code,
divider or table; a paragraph there keeps its alignment and marks. A cell
has three attributes, `colspan`, `rowspan` (whole numbers 1–50,
`DocumentValidationRule.TABLE_CELL_SPAN_MAX`) and `colwidth` (`null`, or
one width per spanned column: a whole number of pixels up to 2000,
`TABLE_COLUMN_WIDTH_MAX`, or `0` for a column without one —
prosemirror-tables writes `[w, 0]` into a cell spanning a resized and an
unresized column — never all zeros); Tiptap's fourth, `align`, is left out
(alignment is the paragraphs' `textAlign`). Defaults are stored explicitly
(`colspan: 1, rowspan: 1, colwidth: null`, as the editor writes them). **A
row may have no cells** (stored without `content`, as ProseMirror writes
it): prosemirror-tables leaves one when a rowspan from above covers all its
columns (ADR-0009, «Уточнение 2026-10-05», which also records the `0`
width). In the editor a pasted cell's attributes are clamped in
`parseHTML` (`getPastedCellLayout`, `normalizeColumnWidths`,
`libs/helpers/`: a colspan is cut to the columns the pasted table really
has from the cell on, at most 50; a `colwidth="99999"` or a `<col width>`
of 5000 is 2000; `<colgroup>` widths are taken by column, counting
colspans to the left, rowspans from above and `<col span>`) and its content is rebuilt as paragraphs (`getCellParagraphs`: a
`<p>` is kept, the text of any other block — list item, heading, `pre`, a
nested table's cell — becomes a paragraph), so a Google Docs or Excel
table saves without 422; after every transaction an `appendTransaction`
brings every cell back into range (a drag can end between pixels or past
2000px). `Table` is `resizable` (column edges drag while the editor is
editable; a viewer gets no handles and no `columnResizing` plugin),
`cellMinWidth` 80 (`TABLE_COLUMN_WIDTH`, `libs/constants/`) and
`renderWrapper: true`, so its `renderHTML` — and so the static render,
`getHTML()` and a copied table — has the same `div.tableWrapper` and
`<colgroup>` widths its node view draws: nothing moves at mount. A
reader's wrapper (the viewer's node view, `DocumentTableView`, and
`renderHTML`, which is the static render) is a focusable region
(`tabindex="0"`, `role="region"`, "Table"), so a wide table scrolls with
the arrow keys in Safari too; an editable editor's is not. Every `th` has
`scope="col"` (the only header is the header row). Tab and Shift+Tab move
between cells, Tab in the last cell adds a row (Tiptap's); Shift+Tab in
the first cell of a table inside a list item stays put instead of lifting
the item. The toolbar's "Table" button (named "Table options";
`TableMenu`, `libs/components/table-menu/`, a shadcn `DropdownMenu`, the
last toolbar control) has Insert row above/below, Insert column
left/right, Delete row, Delete column, Wider column / Narrower column
(40px steps within 80–2000px, written into every cell of the column as
prosemirror-tables' drag does: the keyboard's way to resize,
`table-column-width.helper.ts`), Reset column widths, "Header row" (a
`menuitemcheckbox` for the first row) and Delete table; its button is
`aria-disabled` (and drawn in `foreground-400`) outside a table, an item is disabled where the command
would not apply (`editor.can()`; deleting the only row or column, which
prosemirror-tables' `can()` does not catch, via `selectedRect`). No
merge/split (decision 2). "Table" is a `DOCUMENT_INSERT_ITEMS` entry (3×3
with a header row, caret in its first cell); it does not apply inside a
table, a callout or a checklist item (`isTableAllowed`), and
`isDividerAllowed` now refuses a table too, so in a cell "/" offers only
"Text". Shared: `DocumentTableCellNode`, `DocumentTableRowNode`; the
schema accepts a table wherever a block may stand except a callout and a
checklist item; `sanitizeDocumentContent` runs each cell's paragraphs
through `sanitizeParagraph`; the excerpt reads the cells row by row, left
to right; `getDocumentTitle` finds no heading in a table. Styles in
`globals.css`: the wrapper scrolls a table wider than the column
sideways, cells framed with `table-border` (3.1:1 on white), the header
row `muted` and semibold, `.selectedCell` tinted with a 2px
`foreground-600` frame inside, `.column-resize-handle` in
`foreground-600`; `isDocumentBlank` treats an empty table as written.

Attachment nodes (ADR-0022, decisions 3 and 5; ticket attachments/03;
`DocumentImage`, `DocumentFile` in `libs/extensions/`). Two block atoms with
no content: `image` (`attrs: { attachmentId, alt }`) and `file` (`attrs: {
attachmentId, name, size }`), `DocumentNodeType.IMAGE` / `FILE`. Allowed where
a block may stand (top level, quote, list item) and nowhere a callout, a
checklist item or a table cell takes only paragraphs. The schema is
`z.strictObject`: `attachmentId` a lower-case UUID, `alt` at most 200 code
points (`DocumentValidationRule.ATTACHMENT_ALT_MAX_LENGTH`; may be left out),
`name` at most 255 UTF-8 bytes and `size` a whole number 0 to 25 MiB, no
control characters, **no other attribute** (`src`, `documentId` and `url` are
refused: 422 on `POST /documents`, 4422 in a room). `sanitizeDocumentContent`
writes `alt: ""` by default and keeps `alt` and `name` in NFC;
`getDocumentTitle`, `getDocumentExcerpt` and `getDocumentSearchText` skip both
nodes (attachments are not search-indexed, ADR-0022, decision 10). The server
never checks that the file exists: a node whose attachment was deleted is
valid and draws "File unavailable". Repairs (`getDocumentContentRepairs`) do
not touch them. **The document's id is never an attribute**: the page passes
it as the extension option, `getDocumentExtensions(…, { attachmentSource })`
(`DocumentWorkspace` / `PendingDocumentWorkspace` take `documentId`, the
stored document's page gives `document.id`), and it builds
`/api/documents/<documentId>/attachments/<attachmentId>` (the Next bridge
behind it is ticket attachments/04); without it (the version preview, a
draft) the image reads "File unavailable" and a file has no link. The
editor's `div.document-image > img[loading=lazy]` replaces itself with the
same unavailable block when the file fails to load; a file is
`div.document-file` with the name, the size (`formatDocumentVersionBytes`) and
a "Download" link; the static render draws both through `renderHTML`, the
same HTML as the node view (no shift at mount). `parseHTML` reads only the
node's own `div[data-type][data-attachment-id]` and its `data-alt`,
`data-name`, `data-size`: a pasted `<img src="https://…">` makes no node and
no outside address. The "Image" and "File" entries of `DOCUMENT_INSERT_ITEMS` and the upload
are "Inserting attachments" above. The schema version changed with them (the node list):
`ACCEPTED_PREVIOUS_SCHEMA_VERSIONS` (`9bca6e84`, the list before `image` and
`file`) and `isDocumentSchemaVersionAccepted` (shared) let history reads and
restores (`DocumentVersionService`) and the local copies of the editor
(`applyLocalCopies`, `hasOutdatedCopy`) take the previous schema, since the
new one is a strict superset (the content is still checked by the schema); the
ticket and the room's upgrade keep strict equality (4426, an older open
client reloads).

Live editing (ADR-0010; ticket collaboration/02, its «Решения»).
`/documents/[id]` has no autosave: the document is edited in its room on
the backend. `DocumentSaveProvider` creates the page's `Y.Doc` and, in an
effect, the connection (`createCollaborationConnection`,
`libs/helpers/`, plain TS around y-websocket's `WebsocketProvider` with
`connect: false` and `disableBc: true`). Before every attempt it takes a
single-use ticket from the server action `collaborationTicketAction`
(`frontend/src/packages/documents/`: the id checked as a UUID, `POST
/documents/:id/collaboration-ticket` with the schema version from
`getDocumentSchemaVersion`, the answer checked with the shared schema, a
401 to `/session-expired?next=/documents/<id>`; the browser gets `{
ticket, url, access, userId }` or `not-found`; a ticket whose `userId` is
not the page's user — someone signed in as another user in this browser
since the page was drawn — stops the connection with the final status
`session-changed`, "You're signed in as another user now." + Reload) and opens
`<url>/yjs/<documentId>?ticket=…`. `url` comes from `COLLABORATION_URL`,
a server-side variable next to `API_BASE_URL` (`getCollaborationUrl`,
`libs/packages/api/`: a `ws:` or `wss:` origin, `wss:` only under
`NODE_ENV=production`, else the action answers its generic error and the
server logs the bad value once), so it is not baked into the bundle.
`createCollaborationConnection` and `hasRemoteChange` are imported from
their own files, not the helpers barrel, which the server-rendered page
reads. The library never
reconnects by itself (`shouldReconnect` false, every close turns
`shouldConnect` off); the connection waits 100 ms doubling to 2.5 s
between attempts and starts over after a sync. Close codes
(`CollaborationCloseCode`; the ticket names `protocolVersion` 2 every time, and
`expectedGeneration` from the page's second ticket on — the first names the
page's generation, kept next to the Y.Doc like `knownClientIds`): 4000, 1012, 4401, a close by the provider's own 30 s
watchdog and any code outside 4400–4499 reconnect (4401's next ticket request redirects to
`/session-expired`); 4400, 4403, 4404, 4409, 4410 (`trashed`), 4413, 4422, 4426, 4429, any
other 44xx (4411 `generation-changed`, 4427 `update-required` among them), a
ticket answered `not-found`, `generation-changed` (409: the document was
restored since this page's Y.Doc was made, or a ticket naming another
generation than the page's) or `update-required` (426), a ticket with another role
whose `router.refresh()` did not redraw the page within 5 s, a second
4000 in a row (no ack between them) whose ticket brought the page's own
role (the room closes a
viewer's change with 4000, and a tab whose Y.Doc holds one would send it
on every attempt) (both `access-changed`) and the editor's `contentError`
(`enableContentCheck`; only what y-tiptap's `createChecked` lets through
reaches it, such as `code` with another mark) are final: a message and Reload
(`reloadWithoutPrompt`), the editor read-only, no new attempt; with a local
copy of this tab's changes the message offers the choice of ADR-0014,
decision 6 instead — "Save as a copy", Reload, "Discard changes" by status
(see "Local copies" and "Save as a copy"). The ack
(`CollaborationYjsMessageType.ACK`, a handler in
`provider.messageHandlers`) goes to the change's author only, once per
accepted message. The `COMMENTS` notice (type 5, ticket comments/03) has its
handler beside it: `createCollaborationConnection`'s optional
`onCommentNotice(notice)` gets it decoded and checked with
`collaborationCommentNoticeValidationSchema` (shared; the lib0 encoding is the
backend's and the decoding the connection's, shared holds only the schema), an
unreadable one is skipped with one `console.warn` per connection and nothing
closes; `onCommentsResync()` is called at every sync, the first and each after a
reconnect. `DocumentSaveProvider` hands them to
`subscribeToComments(listener)` in its context (listeners in a ref `Set`, no
React state per notice; `{ type: "notice", notice }` or `{ type: "resync" }`,
the returned function unsubscribes, a throwing listener does not stop the
others); `sendAfterLeaving`'s connection passes neither. "Saving…" while this tab has changes no ack has covered,
else "Saved": the page keeps counts next to its Y.Doc
(`createPendingChanges`: updates made, updates confirmed), the connection
notes how many were made when each update or sync step 2 left and an ack
confirms the oldest note. Counted by updates, not state vectors: a deletion
leaves the state vector as it was. A viewer never waits: its changes are
never acknowledged. **A
reconnection never sends this tab's Y.Doc to a rebuilt room**: the
connection remembers every client id it saw in the server's state vectors
(sync step 1, acks), and if the server's sync step 1 lacks one, it does
not answer (no sync step 2) and stops with "This document was reloaded
elsewhere" + Reload; a room built again from the stored JSON has other
structs, and merging the old Y.Doc into it would double the text. A
server crash that lost a room's unwritten changes looks the same and
needs Reload too. The seen client ids (`knownClientIds`) live next to the
page's Y.Doc, like the pending counts, and every connection on that Y.Doc
shares them, so a new connection refuses a rebuilt room exactly as the old
one would. Leaving the page (a navigation inside the app) — a stored
document or a new draft — while the room has not acknowledged this tab's
changes hands the Y.Doc to `sendAfterLeaving` (in `DocumentSaveProvider`):
one connection sends them and closes on the ack, on a final status or a
role change, or after 30 s. Never for a viewer, never after the page's
connection reached a final status (after "reloaded elsewhere" it would
double the text). Its ticket comes from
`collaborationTicketAfterLeavingAction`, which never redirects: no session
cookie and a 401 come back as `unauthorized` (through
`requestApiWithSessionOrUnauthorized`) and the connection closes, since a
redirect from a server action would move the page the user went to, with
the left document in `?next=`. Presence (ADR-0010, decision 14; ticket collaboration/04, its
«Решения») is the page's: `DocumentSaveProvider` creates one `Awareness`
next to the Y.Doc (in the browser only; destroyed a task after unmount)
and hands it to every connection of the page and to the editor;
`sendAfterLeaving`'s connection gets `awareness: null`, an awareness of
its own with no local state; it sends no presence and reads none (the
room's join message may still hold the left page's state under the tab's
client id, which would otherwise become its local state and go back
out). It leaves the tab at most
ten times a second, and only this tab's own state (the provider's
listener is replaced by a throttled one that would otherwise also send
back what the room sent). Before each attempt the connection forgets the
presence clocks of clients that have no state (`awareness.meta`): the room
sets those clocks and a room opened again (after 1012) starts them over,
which y-protocols would otherwise drop as stale. The editor draws everyone else's caret and
selection with `DocumentCollaborationCaret`
(`libs/extensions/document-collaboration-caret.extension.ts`, on
`@tiptap/extension-collaboration-caret`, a viewer's editor too):
`user.color` in presence is a palette key, and y-tiptap draws only
`#rrggbb` (and warns on every redraw otherwise), so the extension reads
presence through `getCaretAwareness`, which hands it a copy of each
state the room vouched for with a fixed `color` and the key in
`presenceColor`. A caret is `span.collaboration-caret[data-color]`
(`aria-hidden`: inside the text box anything it said would split the
words it sits in; the avatar list says who is here), a 2px bar in
negative margins that takes no width, with the name above it; after
each redraw a plugin places every label against what would clip it (a
table's wrapper, a code block's `pre`, else the page's scroll area;
`getCaretLabelPlacement`): `data-placement="below"` on a container's
first line, `"line"` with no room either way (a one-line code block, a
one-row table; ticket collaboration-debt/03), and `data-align="end"`
(leftwards) near the right edge, so a label is never cut off and never
grows a scroll area (measured against the scroll content, not its
on-screen box, so a scroll changes nothing; all carets are measured
before any is written, and only a changed value is). At `"line"` the
label would hide the text to the caret's right, so the caret shows a
6px tab in its colour at the top of the line instead
(`span.collaboration-caret__tab`) and the label, `visibility: hidden`
(its size still measured), opens over the line once the pointer has
rested on the tab for 300 ms (`data-label-open`) and stays while the
pointer is on it. No part of a caret takes the pointer, so a click or a
drag there reaches the text; the plugin view tells the hover from the
tab's and the open label's boxes on `pointermove` over the editor
(`createCaretLabelHover`). Escape anywhere (a capturing `keydown` on the
document) or a press in the editor closes the name, or cancels one
still waiting (`data-label-dismissed`), until the pointer leaves that
caret; a name opens only for the caret still hovered, still in the
editor and still at `"line"`. A
selection is
`span.collaboration-selection[data-color]`; colours from the
`--presence-*` tokens in `.document-content`. The top bar's
`CollaboratorPresence` (`libs/components/collaborator-presence/`) lists
the people in the room from the same awareness (`getPresenceUsers`: the
user first, each person once, however many tabs), as a list "People in
this document" whose items read the full name ("(you)" for the user);
from five people on, three avatars and "+N" ("and N more: …"). Coming
and going is not announced. The page passes the signed-in user
(`{ id, name }` from `GET /auth/me`) to the provider. `CollaborativeDocumentWorkspace` shows
`PendingDocumentWorkspace` — the same frame and static HTML, no editor —
until the first sync, then mounts `DocumentWorkspace` with `collaboration:
{ document, onContentError }` (no `content`): an editor bound to the
still empty Y.Doc would write its own empty paragraph into it for every
client. `getDocumentExtensions(…, { collaboration })` swaps StarterKit's
`undoRedo` and `trailingNode` for `Collaboration` (Yjs undo: Mod-z,
Mod-y, Shift-Mod-z, only this tab's changes) and
`CollaborationTrailingNode`, and adds `CollaborationReadOnly`, which
drops a local document change while the editor is read-only (a command
in a viewer's editor would otherwise reach the Y.Doc). **`@tiptap/y-tiptap`
3.0.9 is patched** (`patches/@tiptap__y-tiptap@3.0.9.patch`,
`patchedDependencies` in `pnpm-workspace.yaml`; re-check it on any y-tiptap
upgrade): where it deleted from the Y.Doc an element ProseMirror cannot
build (a list emptied by two concurrent deletions — which also deleted an
item a third client added at the same moment, and made a viewer's Y.Doc
differ from the room's), it now shows the element filled by ProseMirror's
`createAndFill` and does not write the fill to the Y.Doc while nobody edits
it; the room's adding repair then reaches everyone (ticket
collaboration/05). Typing into the filled item before that repair arrives
writes the item (the list ends with the room's empty item and the typed
one; nothing is lost). An element even `createAndFill` cannot build (an
unknown node type, which the 4426 schema check keeps out) is left out of
the view and of y-tiptap's mapping, so the next local edit at its level
still deletes it from the Y.Doc. Every
`appendTransaction` of ours — `BlankDocumentTitle`, the ordered list,
code block and table normalizers, prosemirror-tables' `fixTables` (wrapped
in `DocumentTable`) and `CollaborationTrailingNode` — skips a batch
holding a transaction from the Y.Doc (`hasRemoteChange`, on
`isChangeOrigin`; ADR-0010, decision 13). y-tiptap does not write a fix
appended to a received change into the Y.Doc, so such a fix would leave the
editor's document different from the Y.Doc. The top bar's status:
"Connecting…" until the first sync (after 5 s without one, "Offline"),
"Saving…", "Saved", "Offline — changes will sync when you reconnect"
(an alert, with "Saved" announced when it ends) and the final messages;
a viewer sees "View only" and only a final message. Closing the tab asks
while the server has not acknowledged a change of this tab and its local
copy (below) could not be written. "Edited just
now" replaces the page's label once the Y.Doc changed after the sync; the
status bar shows no version (it counts the room's writes). A ticket that
brings another role calls `router.refresh()`: the page keys the provider
by `<id>:<access>`, so the editor starts over with the new role. Tests:
`collaboration.test.ts` (two editors over two Y.Docs and an in-memory
queue), `create-collaboration-connection.helper.test.ts` (a fake
websocket and an in-memory room on y-protocols), the page tests with a
fake connection.

Local copies (ADR-0014, decisions 1–4, 6 and 8, and its «Уточнение
2026-10-27»; ticket offline-resilience/01). A tab's unconfirmed changes
survive closing, reloading or a crash of the tab:
`frontend/src/libs/packages/local-copies/` keeps them in IndexedDB,
database `driftless-local-copies` v1. The package is the writer
(`local-copies.package.ts`) over two inner packages, the IndexedDB layer
(`libs/packages/local-copy-store/`) and the cross-tab notice
(`libs/packages/local-copy-notice/`); its barrel exports only
`createLocalCopyWriter`, `readLocalCopies`, `isLocalCopyStorageAvailable`,
`LOCAL_COPY_ORIGIN`, Sign out's `countLocalCopiesOfUser`,
`deleteLocalCopiesOfUser`, `readLastUser`, `writeLastUser`,
`refreshLastUser`, the Documents screen's `readDocumentIdsWithLocalCopies`
and `listenForLocalCopyChanges`, and the types. What is read back is checked with Zod
schemas (`libs/validation-schemas/`: Yjs client ids non-negative integers,
updates bytes); a head or an entry off them is no record. Store `copies` holds a record's head
(key `[userId, documentKey, pageId]`: the signed-in user's id,
`document:<id>`, and a random id of the editor page, so two tabs write two
records; indexes `userId` and `userId_documentKey`; `knownClientIds`,
`revision`, which grows with every write, `schemaVersion`, `updatedAt`).
Store `updates` holds the record's Yjs updates, one entry each (key
`[userId, documentKey, pageId, sequence]`). Entry 0 is `base`, the whole
Y.Doc. The rest are every later update, the tab's own and the room's,
merged into `base` with `Y.mergeUpdates` past 100. An append writes small
entries and the head, never `base`. Store `meta` holds the last signed-in
user under `lastUser` (`{ userId, email }`, below). `DocumentSaveProvider` of a stored document (owner or editor, not
in Trash) uses `createLocalCopyWriter`. It makes the record (the whole
Y.Doc) when a change of this tab is still unacknowledged a second later
(`CREATE_DELAY`), or at once when the status is `offline` or final, or when
the page is left with one. Online the ack usually comes first and nothing
is written. The writer then appends every update and the grown
`knownClientIds`: writes go in order, and updates that arrive while a write
is out go together in the next one. A record that is gone, or a failed
write, is made again from the whole Y.Doc. The record is deleted when the
status becomes `saved`; a record queued before that ack is never written.
`sendAfterLeaving` deletes it on its own ack. When the page opens, it reads
the user's records of the document before `createCollaborationConnection`,
waiting at most 1.5 s (`LOCAL_COPIES_READ_TIMEOUT`); after that it connects
without them and does not apply a late answer. It applies each record
(`base` and `updates`, origin `LOCAL_COPY_ORIGIN`, which is never written
back) through a Y.Doc of
its own first: a record that throws or leaves structs waiting for ones it
lacks never reaches the page's Y.Doc and is deleted (logged by error name
only). It adds one to
`pendingChanges.made` per record, so the status says "Saving…" until the
ack, and the connection's listener, created later, does not count them
again. It joins their `knownClientIds`, so a room rebuilt from the JSON is
`reloaded-elsewhere` after a reload too. Then, in one transaction, it
writes its own record and deletes each record it read only while its
`revision` is unchanged, so a live second tab keeps its record. Keys a page
deleted (takeover, deletion after the ack, Discard) go to the tab's other
pages and, through `BroadcastChannel("driftless-local-copies")` (`{ type:
"taken", keys }`), to other tabs. A page whose changes are still
unconfirmed writes its record again. The sync step 2 sends the copy. If
any record read is of another schema version, the page applies none, holds
them all (`writer.keep`: no write) and does not connect: it offers "Save as
a copy" and "Discard changes" at once ("Your unsaved changes are from an
earlier version of the editor."; `hasOutdatedCopy`). A viewer's page (after
the owner lowered the role) and the owner's page of a document in Trash
read the records too and only hold them: nothing is applied to the page's
Y.Doc or written, the viewer's connection opens at once, and in Trash the
copy waits for Restore, after which the same provider applies it. The page
that created a document reads nothing. `beforeunload` stays quiet only while every update is committed
(`isWritten`: record written, last write fine, nothing buffered or in
flight, read when the event comes). In the first second, while a write is
out, after a failed write (`QuotaExceededError`) and without IndexedDB it
asks, as before. Storage failures are a `console.warn`, once per kind of
failure. On a final status with a copy the status offers what
`COPY_ACTIONS` (`save-status.tsx`, the table of ADR-0014, decision 6) says.
"Discard changes" everywhere but `session-changed` (`hasLocalCopy`,
`discardLocalChanges`: the page's own record and those it read or holds,
each only with an unchanged `revision`, are deleted in one IndexedDB
transaction (`discardLocalCopies`), so another tab reads all of them or
none, then
`reloadWithoutPrompt`). "Save as a copy" on `reloaded-elsewhere`,
`trashed`, `deleted`, `unavailable`, `access-revoked`, `access-changed`,
`schema-mismatch`, `invalid-change` and `too-large`. Reload on
`rate-limited`, `protocol-conflict`, `cannot-open`, `closed` and
`content-error` (it sends the copy again), and, as in ADR-0014's
«Уточнение 2026-10-27», on `schema-mismatch` (the new version offers the
copy at once) and `trashed` (owner only; Trash keeps the copy for after
Restore). A viewer's page with a copy offers "Save as a copy" and
"Discard changes" before any refusal ("Your unsaved changes can't be
applied: you can only view this document."). On
`session-changed` only Reload: the copy is the first user's, the writer
stops (`close()`: the updates made before it still go into the first
user's record, a record waiting for its second is made now, then nothing
more is written or deleted) and Discard would delete it under the new
session. The writer and the read are cached per user and document, and
both editor pages key their providers by the user too
(`<id>:<access>:<userId>`; the draft's `<draft>:<userId>`), so a page drawn
again for another user starts over with a new Y.Doc. Tests use
`fake-indexeddb` (frontend dev dependency, pinned; `fake-indexeddb/auto`
for `IDBKeyRange`). The Documents screen's mark is "Unsent changes on the Documents screen" below.

Working without a network (ADR-0023, epic `offline-first`; ticket
offline-first/01 is the decision and its spike; ticket 02 builds the service
worker, the shell and the manifest, the snapshots and the offline screens are
tickets 03-05).
It lifts ADR-0014's refusals of a service worker, of opening the app and the
Documents list offline, and of storing every opened document (owner's
decisions of 2026-11-08: on by default, "Make available offline" in the user
menu, installable PWA). Pages and RSC answers are never cached: a service
worker keeps only `/_next/static` and one prerendered client route, the
offline shell, which it serves for any address when the network fails, and the
shell draws from IndexedDB (database `driftless-offline`, one snapshot per
opened document: whole Y.Doc, title, excerpt, owner, access, dates, `space`,
`generation`, `knownClientIds`, `schemaVersion`; 200 MiB budget, least
recently opened evicted, never one with unsent changes). The shell's first
render must not read the address (React error 418), its navigation is its
own (a `<Link>` offline falls back to a full load), and `sw.js` must carry
the build id or a stale shell stays. The session is gated offline by a
non-httpOnly `session-expires` cookie and its copy in IndexedDB: after expiry
snapshots are wiped and the ADR-0014 local copies stay. Sign out and the
switch wipe the snapshots too. Details and the spike's numbers are in
ADR-0023.

The service worker, the shell and the manifest (ADR-0023, decisions 1, 4 and
8; ticket offline-first/02). `frontend/public/sw.js` is a **build product**
(git-ignored): `scripts/generate-sw.mjs`, run by `pnpm --filter
@driftless/frontend build` (and `pnpm --filter @driftless/frontend
sw:generate` for a dev check), joins `sw/sw.template.js` with the pure routing
function `sw/get-request-route.ts` (transpiled and inlined; vitest tests it)
and writes a fresh build id into the file, so every build gives the browser new
bytes and the worker reinstalls. Install fetches the shell page
`/offline-shell` (`cache: "reload"`), the `/_next/static/**` files it names
and the fonts its stylesheets name, plus the three icons, into one cache
`shell-<buildId>`, all or nothing, then `skipWaiting`; activate claims the
clients and deletes every other `shell-*` cache. `/offline-shell`
(`app/offline-shell/page.tsx`, a client page prerendered as `○`, outside
`APP_ROUTE_ACCESS`, so it needs no session) says "You're offline" with a "Try
again" link that reloads, and reads nothing yet; its first render must not read
the address. The worker answers only two things: a **navigation** (network
first; the cached shell when the network did not answer, whatever the address)
and a GET of `/_next/static/**` (cache first). It does **not** intercept: a
non-GET request, a server action (`Next-Action`), an RSC request (`?_rsc=` or
the `RSC` header), another origin, `/session-expired`, `/auth/*`, `/share/*`,
`/space-invite/*`, `/p/*`, `/api/*`, and it never sees a websocket. No page or RSC
answer is stored, and online nothing changes. `ServiceWorkerRegistration`
(root layout) registers `/sw.js` (scope `/`, `updateViaCache: "none"`) in
production, and in development only with `NEXT_PUBLIC_SERVICE_WORKER=1`; not on
`/sign-in` and `/sign-up`. `proxy.ts`'s matcher leaves out `sw.js` (the
manifest and the PNG icons were already out). `app/manifest.ts` gives the
installable app: `Syncpad`, `start_url` and `scope` `/`, `standalone`, white
theme and background, icons 192 and 512 (`any`) and a 512 `maskable`, with
`apple-touch-icon.png` and the viewport's `themeColor` in the root layout.

Offline snapshots (ADR-0023, decisions 2, 3, 5 and 6; ticket
offline-first/03; `frontend/src/libs/packages/offline-snapshots/`). The offline
document view reads one ("A document with no network" below); the list is
"The Documents list with no network" below. IndexedDB
`driftless-offline` v1, its own database beside `driftless-local-copies`: store
`heads` (key `[userId, documentId]`, index `userId`: everything but the Y.Doc,
`bytes`, `lastOpenedAt`, `savedAt`), `states` (the `Y.encodeStateAsUpdate` under
the same key, so eviction and the list read heads only) and `meta` (the switch
`offlineAvailable:<userId>`, `persistAsked:<userId>`, the session marker's
copy). A head holds `title`, `excerpt`, `owner { email, fullName } | null`,
`access`, the dates, `archivedAt`, `trashedAt`, `space`, `generation`,
`knownClientIds` and `schemaVersion`; what is read back goes through Zod schemas
(`libs/validation-schemas/`), and a record off them is no snapshot. The package
never goes to the network and is plain TypeScript (no React); every read and
write is bounded by `settleWithin` (1.5 s) and answers a value, a failure is one
`console.warn` per kind. `GET /documents/:id` carries no owner or excerpt: the
page hands the owner (the user's own for an owner, else the sidebar's recent
list, else `null`) and the dates as `offlineInfo`; the title and excerpt are read
from the Y.Doc at write time (`getDocumentTitle` / `getDocumentExcerpt` over the
repaired, sanitized content). **When it is written**: `useOfflineSnapshot` (in
`DocumentSaveProvider`, through `createOfflineSnapshotWriter`) writes at the first
sync, then at most once per `OfflineSnapshotRule.WRITE_INTERVAL` = 10 s while the
Y.Doc changes, on `visibilitychange` to hidden and `pagehide`, and when the page is
left; one write in flight, never awaited by the editor; not for a document in
Trash or a draft with no document id yet. **Budget**: `min(200 MiB, what the user
holds + half of the free quota)` (`navigator.storage.estimate()`) of summed
`bytes` per user; one transaction puts the snapshot and evicts the least recently
opened (`lastOpenedAt`, set only by an opening write) until it fits, never the
document being written and never one with a record in `local-copies`
(`readDocumentIdsWithLocalCopies`; a draft awaiting creation has no snapshot yet
and its record moves under `document:<id>` on create); if it still does not fit the
transaction aborts (nothing evicted for nothing), the result is `no-room` and one
warning says so. `navigator.storage.persist()` is asked once per user after the
first written snapshot and when the switch is turned on. **Reading**
(`listOfflineSnapshots`, `readOfflineSnapshot`) first runs `checkOfflineSession`;
another user's snapshot is never found, and a snapshot of another
`getDocumentSchemaVersion()` is listed as `isOutdated` and read as `outdated`
(head only, no Y.Doc; `ACCEPTED_PREVIOUS_SCHEMA_VERSIONS` is not used here,
ADR-0023, decision 7). **Deleting**: a 404 of the document page
(`AbandonedLocalCopy` on `not-found.tsx`) and the final statuses `access-revoked`,
`deleted` and `unavailable` (a ticket refused with 404) delete that snapshot;
"Make available offline" in the user menu (`DropdownMenuCheckboxItem`, on unless
turned off, `meta`) erases the user's snapshots in the same transaction when turned
off and makes later writes answer `disabled`; Sign out (`SignOutForm`) and the end
of the session erase them too (local copies stay on expiry, Sign out's own
deletion of them is as before). **The session marker** (decision 5): the
non-httpOnly cookie `session-expires` (the end in milliseconds, nothing else,
`Path=/`, `SameSite=Lax`, `Secure` outside development) is set by `startSession`
and deleted wherever `session` is, only in `libs/packages/session/`. Sign-in and
sign-up copy it into `meta.sessionMarker { userId, expiresAt, highWaterAt }`
(`recordSessionMarker`); every page with `UserMenu` makes sure of it
(`ensureSessionMarker`, `libs/helpers/`, imported from its own file): without the
cookie (a session opened before the epic) it `POST`s `/api/session/expiry`
(`postSessionExpiryResponse`, `packages/users/api/`: `refreshSessionExpiryMarker`
asks `GET /auth/me`, whose answer now carries `session: { expiresAt }`, optional
in `authMeResponse` so deploy order does not matter, sets the cookie and answers
`{ expiresAt }`; its own 401 with no redirect, 502 when the backend sends no
expiry; the route is behind the proxy like `/api/notifications`, no matcher
change). `checkOfflineSession` is `valid` when the marker exists, the cookie is
there, `now` is before the earlier of the cookie's and the copy's end and the
clock has not stepped back more than 5 minutes behind `highWaterAt` (which only
grows); a marker with no cookie, or any of the rest failing, is `expired`: the
user's snapshots and the marker are erased (local copies stay); no marker is
`missing` and erases nothing. The sign-in form runs the check once on mount, which
is how `/session-expired` (a route handler, no client code) ends in erased
snapshots. Cost, measured in headless Chromium and Node (ticket result): encoding
a 955 KB document's Y.Doc (1.1 MB) takes about 5 ms, putting head and state about
0.6 ms (default durability, so not a disk flush), a 3 KB one 0.03 and 0.1 ms.

A document with no network (ADR-0023, decisions 1, 5, 6 and 7; ticket
offline-first/05; `frontend/src/_pages/offline-document/`). There is no
route of its own: the service worker serves `/offline-shell` on
`/documents/<id>`, and the shell page (`app/offline-shell/page.tsx`) reads
`location.pathname` after mount (`useSyncExternalStore` with a `null` server
snapshot, so the first render is the cached HTML's and never differs, React
error 418): a document address (`getOfflineDocumentId`: a UUID, not `new`)
renders `OfflineDocument`, any other address the old "You're offline" screen.
The view asks the session marker who the user is
(`readOfflineSessionUser`: `valid` with the marker's `userId`, `expired`,
`missing`), then `readOfflineSnapshot`. `expired` is "Sign in to continue" and
nothing is drawn; `missing`, no snapshot or a state the content schema refuses
is "This document isn't saved on this device."; a snapshot of another schema
version is "This document was saved by an earlier version of the editor.
Connect to open it." and no Y.Doc is built. Otherwise the view mounts the
stored document's own `CollaborativeDocumentWorkspace` inside
`DocumentSaveProvider` with `offlineOnly` (`{ state, generation,
knownClientIds }` from the snapshot): the Y.Doc starts as the snapshot's,
`generationRef` and `knownClientIds` are the snapshot's (so the return of the
network, ticket 07, is not `reloaded-elsewhere`), no connection, ticket or
server action is made, and the status is "offline" ("Offline — changes will
sync when you reconnect"). The connection effect's offline branch reads the
document's local copies as the online page does, applies the ones of the
snapshot's generation (a record of another generation is held as an abandoned
"restore" copy, one of another schema version holds them all and offers Save as
a copy / Discard), then marks the page synced so the editor mounts; every edit
is `writer.save(update)` and `writer.createNow()` at once, so the record is
written as on an online page whose status is "offline" and survives a reload.
A viewer's page writes no copy and its editor is read-only. The offline
snapshot itself is not rewritten from this page (`useOfflineSnapshot`
`isDisabled`: it writes after a sync, and nothing was synced). The top bar
(`EditorTopBar` `isOffline`) uses plain anchors (no router offline) and shows
only the status and one hint in place of Share, Version history, Comments and
the options menu; the sidebar, its Recent list and the notifications bell are
not drawn, comments are disabled, and an image or file draws "File unavailable"
and uploads are refused with the offline message (ADR-0022).

Creating a document with no network (ADR-0023, decisions 1, 2, 9 and 10; ticket
offline-first/06; `frontend/src/_pages/offline-draft/`). The service worker serves
the offline shell on `/documents/new` too; after mount `app/offline-shell/page.tsx`
reads the address (`isOfflineDraftPath`) and draws `OfflineDraft`, whose first render
is the shell's own. The session marker says who the user is (`expired`: "Sign in to
continue", `missing`: "Open the app online once…"); the draft id is the address's
`?draft=` when it is a UUID, else a new one that `NewDocumentWorkspace` puts into the
address. The editor is the online draft's `NewDocumentWorkspace` in
`DocumentSaveProvider` with `offlineDraft`: no server action, ticket or
`documentCreateAction`. `create` sends nothing while `offlineDraft` is set or
`navigator.onLine` is false (and a create that failed with the network gone waits too):
the draft's local copy (`draft:<id>`) gets `draft.pendingCreate: true` (`setDraft`, an
optional head field, no database version change; the next real POST writes the copy
without it), and the draft status is `waiting`, "Will be created when you're back
online", shown as progress, not as "Couldn't save". `hasUncertainCreate` keeps its own
meaning (a POST may have reached the backend). `beforeunload` stays quiet while the
record is written, as for any draft. When the network returns, the shell page waits for
the copy's write and reloads, so the online `/documents/new?draft=<id>` page restores
the draft from its copy and creates it at once under the same key; an online page that
lost and regained the network creates on the `online` event. `POST /documents` is
idempotent by `draftId`: a repeat after a lost answer is a 200 with the same document,
never a second one. The offline list enables "New document" (a plain `<a>` to
`/documents/new?draft=<fresh uuid>`, made after mount) and shows the user's pending
drafts (`readPendingDrafts`) as tiles "Not created yet" under "Waiting to be created".
A draft has no offline snapshot, so snapshot eviction cannot touch it. Sign out and
`session-changed` behave as for a draft online. An open offline *document* page that
gets the network back is "Return of the network" below.

Return of the network (ADR-0023, decision 10; ticket offline-first/07, the
last of the epic). No new mechanism: every path ends in the ordinary online page
and ADR-0014's choices. An open offline *document* page (the shell on
`/documents/<id>`, `DocumentSaveProvider` with `offlineOnly`) listens for
`online`; once its local copy is written (`createNow`, then `isWritten()` polled
for at most `OFFLINE_RETURN_WRITE_TIMEOUT` = 5 s; a page whose changes cannot be
written down, with no IndexedDB, stays rather than lose them) it calls
`reloadPage` onto the same address, so the server renders the stored page and the
normal provider applies the copy and connects. The copy carries the snapshot's
`generation`, so a document restored meanwhile holds it as an
other-generation copy ("Save as a copy" and "Discard changes", never applied,
no doubled text; a ticket naming another generation is 409
`generation-changed`, 4411); a room rebuilt elsewhere is `reloaded-elsewhere`; a
404 / 4403 / 4410 / 4426 end in the statuses of `COPY_ACTIONS` as online; a 401
goes to `/session-expired`, which keeps the copies. One reload per document per
15 s (`OFFLINE_RETURN_RELOAD_GAP`, a `sessionStorage` stamp made when the reload
starts): when `online` fires but the server is unreachable the worker serves the
shell again and a flapping network never loops. A page that gets `signed-out`
from another tab stops for good and reloads nothing. Several documents with a
conflict at once each show their own choice (one page, one status, no shared
window). Presence: an offline page has no connection and sends none, so its
"You" name never reaches anyone; the online page after the reload sends the real
name. Drafts ("Creating a document with no network") and the list ("The Documents list with no network") reload on `online` as before;
the offline list also draws nothing of the user once `signed-out` arrives.
Sign out erases, in the user's one transaction, the snapshots, the marker and the
user's `offlineAvailable` / `persistAsked` flags (`eraseSession` with
`isSignOut`; an expired session keeps the user's switch), and recording a session
marker of *another* user (one marker per browser) erases the earlier user's
snapshots. Cache Storage is not touched: the service worker caches only code
(the shell, `/_next/static`, fonts, icons; `sw-template.test.ts` holds that the
only writer is the install precache), so no page, RSC answer or user datum is in
it. On a shared computer the snapshots stay on the disk until Sign out or the
session's end; Sign out is the way to remove them, and "Make available offline"
in the user menu turns them off. **Limit**: the reload on `online` is the
page's own, and it needs the shell or the server page to be served; when Next
answers and only the backend does not, the user stays on the error page and
the reload by `online` stays there (the page does not retry by itself).

The Documents list with no network (ADR-0023, decision 6; ticket
offline-first/04; `frontend/src/_pages/offline-documents/`). The same shell serves
`/` (any query): after mount `app/offline-shell/page.tsx` reads the address
(`isOfflineListPath`) and draws `OfflineDocuments`; the first render stays the
shell's, whatever IndexedDB holds. The view asks the session marker who the user
is (`readOfflineSessionUser`), then `listOfflineSnapshots` (heads only) and draws
the active ones (no `archivedAt`, no `trashedAt`) newest edit first as cards in
the online groups (Today, Previous 7 days, Earlier), through the online
`getDocumentListItems`, so labels and groups are the same UTC calendar days. A
tile (`OfflineDocumentTile`, `DocumentTile`'s markup without its menu) links with
a plain `<a href="/documents/<id>">`: a full load the worker answers with the
shell, which opens the document view above. "Shared" and "Unsent changes"
(`LocalChangesProvider`) are drawn as online; a snapshot of another schema
version is listed, and the document view explains it. A banner says "Offline —
showing documents saved on this device"; search, Filter, Sort, Archive, Trash and
New document are drawn `aria-disabled` with the title "Not available offline".
No marker or no snapshot: "Open the app online once to use it offline"; an
expired session: "Sign in to continue" and nothing else. On the `online` event
the page reloads, so the server's screen replaces the shell.

Sign out deletes the user's local copies (ADR-0014, decision 7; ticket
offline-resilience/04, its «Результат»), and nothing else does: an
expired session (`/session-expired`, 4401) keeps them, and so does age.
The user menu's and the error page's forms are `SignOutForm`
(`frontend/src/libs/components/sign-out-form/`, a client component around
the server action's form). Its `onSubmit` cancels the submit and first
asks whose session it ends: `userSessionAction` (`packages/users`, a
server action: `GET /auth/me` with the cookie through
`requestApiWithSessionOrUnauthorized`, answering `SessionUserResult`, `{
userId, email }` or `unavailable` — no cookie, a 401, the backend down, an
answer off the schema —, never the token, never a redirect; handed down
as `sessionUserAction` by the pages through `AppSidebar` and `UserMenu`).
A tab may show a page drawn for one user while another signed in since in
another tab, and Sign out ends the session's user, so it is that user
whose copies it counts and deletes, never the page's as well; the dialog
then names their email. `unavailable`, or no answer within 1.5 s, falls
back to the page's user (on the error page, `meta.lastUser`, read at the
same time). It counts that user's records by the `userId` index
(`countLocalCopiesOfUser`: documents and drafts, not pages). With some, an `AlertDialog` "Sign out
and delete unsaved changes?" says "Changes in N documents haven't reached
the server yet. Signing out deletes them from this browser." ("Sign out
anyway" / "Cancel"; it opens over the open user menu, and after Cancel
focus goes back to "Sign out"). "Sign out anyway", and a count of 0
without asking, call `deleteLocalCopiesOfUser`: `{ type: "signed-out",
userId }` to the tab's own writers and over the `BroadcastChannel` to the
other tabs, whose writers of that user stop for good and delete their own
record (a holding page's writer listens too, so its "Save as a copy"
goes) and tell their page once (`createLocalCopyWriter`'s `onSignedOut`):
the page stops for good with the final status `signed-out`, "You signed
out in another tab." and Reload only, as for `session-changed` — the
editor read-only, its connection failed with that status (its next ticket
would have no session; before this it went "Offline" for good), no
create, no write, no connection opened later, no "Leave site?" on close;
the writer never starts again, a reload makes a new provider. A stored
document's page, a draft's, a viewer's (`ConnectionStatus`) and the Trash
banner ("This document is in Trash. You signed out in another tab." +
Reload) all show it. Then one transaction deletes every head and update of
the user (key range `[userId]`…`[userId, []]`) and `meta.lastUser` if it
names them; at the same time `deleteLastUser` deletes that entry on its
own, so a failed records' delete still leaves no email behind. Only then
does the form go (`requestSubmit`, or the action in
a transition if the menu closed meanwhile): after the action's redirect
the page runs nothing. Another user's records stay. A count of 0 still
tells the other tabs, so a record waiting for its second is not written
after Sign out. Each step waits at most 1.5 s (`settleWithin`), in three
rounds (the session check with the meta read, the count, the two
deletes): a backend or an IndexedDB that fails or hangs never keeps the
user signed in, and the form goes at most 4.5 s after the click, besides
the time the dialog stays open. Then the
form goes, and a sonner toast (10 s, from the root layout, so it shows on
`/sign-in`) says so: "Couldn't check this browser for unsent changes" /
"Any that are here were not deleted." when the count failed (nothing is
deleted or told then: the user was not warned), "Unsent changes couldn't
be deleted from this browser" / "Sign in and sign out again to delete
them." when the delete did (with a count of 0, only when the entry's
delete failed too). No IndexedDB at all: the form goes at once,
silently. The error page has no user: sign-in and sign-up write `{
userId, email }` to `meta.lastUser` from the browser after the action
(`writeLastUser`, over any earlier user; the form waits for it, at most
1.5 s, before it navigates), and `UserMenu` (on
every page that draws `AppSidebar`, which now takes `userId`) fills it on
mount only while it is empty or names the same user (`refreshLastUser`,
read and write in one transaction), so a page drawn for an earlier user
(Back, a tab left open) never replaces whoever signed in last. The error
page's form reads it when the session check cannot tell; the dialog names
the email whenever the user is not the page's own ("Unsaved changes of
<email> in N documents will be deleted from this browser."). No `lastUser`: the form goes at once.
Without JavaScript (a form submitted before hydration) Sign out deletes
nothing. Sign out also erases the user's offline snapshots and their flags
(ADR-0023, ticket offline-first/07, "Return of the network" above); they hold
nothing unsent, so they add no warning.

Unsent changes on the Documents screen (ADR-0014, decision 9; ticket
offline-resilience/05, its «Результат»). A card or table row of a
document the signed-in user has a record of in this browser's IndexedDB
(`document:<id>`, any page, any schema version, on every tab of the
screen) shows `UnsentChangesBadge`: "Unsent changes", drawn as
`SharedBadge` (`foreground-600`, no icon), after the title in the table
(after "Shared" when both show) and in a card tile in a row of its own
between the excerpt and the footer ("Shared" is in the footer), after the
title in the document order, outside the link, whose name stays the title, `shrink-0`
while the title is cut, `relative z-10` so the card link's `::after` does
not cover it; `title` "Changes made in this browser haven't reached the server
yet." (a mouse hint only: not focusable, no hidden text, no
`aria-live`; it says nothing about how they are sent, since a copy in
Trash waits for Restore and a viewer's page only holds it). A draft (`draft:<id>`) has
no row and no mark; a document not on the page shown (another page, a
filter) is not counted anywhere. `LocalChangesProvider`
(`_pages/documents/libs/components/`, around the header and the list in
`documents.tsx`, `userId` from `getCurrentUser()`) reads
`readDocumentIdsWithLocalCopies(userId)` (the `userId` index: one
read-only transaction of the heads, document ids only) after mount, when
the tab becomes visible again and on `{ type: "changed", userId }`; one
read at a time (changes heard meanwhile make one more read after it),
each capped at `LOCAL_CHANGES_READ_TIMEOUT` by `settleWithin` (1.5 s,
the editor's `LOCAL_COPIES_READ_TIMEOUT` too: both are
`LocalCopyRule.READ_TIMEOUT` of the local-copies package);
a failed or late read keeps the last answer, so without IndexedDB or
while it hangs no row is marked and the list is as before. A row reads
its own answer through `useSyncExternalStore` (`useHasLocalChanges`),
`false` on the server and at hydration: the HTML has no mark and nothing
shifts. `signed-out` of the user drops every mark at once and ignores a
read already out. The writer announces `changed` (to the tab's own
listeners and over the `BroadcastChannel`) once a document record is
made, deleted, taken over (`adopt`) or moved from a draft
(`moveTo`), not for an appended update, a draft's record alone or the
deletion that follows `signed-out`.

Save as a copy (ADR-0014, decision 6 and «Решено при согласовании»;
ticket offline-resilience/03). `useSaveAsCopy` (`_pages/document-editor/
libs/hooks/`) makes a page's local copy a new document of the user and
opens it: the writer's `collect()` reads, once every queued write is done,
the page's own record and those it read or holds, each still at the
`revision` it read; `buildDocumentCopy` (`libs/helpers/`) merges their
`base` and `updates` in a Y.Doc of its own (never the page's, which after a
reload with no room or on a viewer's page lacks the copy, and never the
room's: a rebuilt room would double the text; a record Yjs cannot read
whole is left out), reads its JSON (`yXmlFragmentToDocumentContent`),
repairs it (`repairDocumentContent`), checks it with
`documentContentValidationSchema`, sanitizes it, writes "Copy of " before
the title `getDocumentTitle` reads (no heading, or an empty one: a "Copy of
Untitled" heading first, or in it), builds a new Y.Doc from the JSON
(`documentContentToYXmlFragment`; no history of deletions, so a 1.1–4 MiB
Y.Doc fits POST /documents' 1.5 MiB) and checks it as POST /documents does
(`checkYjsDocument`, `documentCreateValidationSchema`); `null` when any
step refuses. Then `documentCreateAction({ state, draftId }, userId)` with
a draft id of the copy's own (`createDraftKey`, kept for the page's life,
so a repeat after a lost answer gets the same document). `collect()`
answers `found`, `none` (another tab took the records over or they are
gone: the page no longer has a copy and the choice goes) or `unavailable`
(the read failed), and the hook waits for it at most
`LOCAL_COPIES_READ_TIMEOUT`: no answer or `unavailable` is "Couldn't save
the copy" with the same button, never a refusal that would leave only
Discard for records still intact. Success: the collected records are
deleted as Discard deletes them (`discard(records)`, each while its
`revision` is as collected) and the page moves to the copy at once
(`router.push`, not waiting for the deletion), only while it is still
mounted: a page left while the copy was created only deletes. While a copy
is saved, the Trash banner's Restore and Delete forever are
`aria-disabled`, and while Restore or Delete forever is out "Save as a
copy" is, and stays so after a restore until `router.refresh()` replaces
the banner (the restored page sends the same records to the room). A local refusal, 413 or 422: "This copy can't be saved." and only
"Discard changes"; the copy stays until the user chooses. An error or
`not-sent`: "Couldn't save the copy", and the same button tries again with
the same draft id. `session-changed`: Reload only. While it runs, "Saving a
copy…" and no button. The editor's status (`ConnectionStatus`) shows it;
on a document in Trash `TrashedDocumentBanner` adds "Save as a copy" (and
"Discard changes" after a refusal). The 404 of `/documents/[id]`
(`app/documents/[id]/not-found.tsx`, `DocumentNotFoundPage`, "This
document isn't available") holds `AbandonedLocalCopy`, a client component
that reads the signed-in user's records of the id in the address
(`useParams`, at most `LOCAL_COPIES_READ_TIMEOUT`) and, if there are any,
offers the same two buttons.

Draft copies (ADR-0014, decision 5; ticket offline-resilience/02, its
«Результат»). A draft on `/documents/new` keeps a local copy too, under
`draft:<draftId>`, `draftId` being the page's `?draft=`. The address
carries it from the mount: `NewDocumentWorkspace` puts `?draft=<id>` into a
bare `/documents/new` (or one whose `draft` is no UUID) with
`history.replaceState` before any edit, never from the create (Next 16
undoes a `replaceState` made while a server action is out). The draft's
record head also holds `draft: { draftKey, hasUncertainCreate,
draftClientId }`: the key the next `POST /documents` carries (it changes
after a 200 that found it taken), whether a create may have reached the
backend, and the client id of the draft's blank title and paragraph. The
provider's Y.Doc starts empty: the draft effect reads the user's records of
`draft:<draftId>` (at most `LOCAL_COPIES_READ_TIMEOUT`) and fills it from
the newest record that applies (through a Y.Doc of its own, origin
`LOCAL_COPY_ORIGIN`; the other pages' records of the draft stay), else
builds the blank `NEW_DOCUMENT` into it; until then (`isDraftReady`) the
workspace is `PendingDocumentWorkspace`, the blank draft without an editor.
Without IndexedDB the blank is built in the effect at once. A restored
draft takes the record's key, uncertain flag and `draftClientId`, counts
one change, takes the record over like a document's page (`adopt`) and is
created at once. Before every `POST /documents` the writer's `setDraft`
writes `hasUncertainCreate: true` with the current key (the record is made
then if there is none; the POST waits for that write, at most
`LOCAL_COPIES_READ_TIMEOUT`, `settleWithin` in `frontend/src/libs/helpers/`). The
flag is cleared when the record moves, and goes back to its earlier value
when no POST left: the action answered `session-changed` or `not-sent`
(`GET /auth/me` failed or answered off the schema; shown as "Couldn't
save" + Retry, not counted as an uncertain create). It is written before
the action because the user check and the POST are one server request.
A 200 then means "maybe this page's document": the page connects, and a
room without `draftClientId` is `reloaded-elsewhere`. After the create
the page puts `draftClientId` into `knownClientIds`, not its own client
id, and `moveTo` moves the record under `document:<id>` in one
transaction (`moveLocalCopy`), where the connection writes and deletes it
as any document's: after a 201 at once, after a 200 only once the
connection is synced, i.e. the room's sync step 1 held `draftClientId`;
a room without it leaves the record under `draft:<draftId>`, an
abandoned copy (ADR-0014, «Уточнение 2026-10-28»). While the draft is uncreated `beforeunload` is quiet when
its record is written, as on a document. `documentCreateAction(payload,
expectedUserId)` first asks `GET /auth/me` with the same cookie the POST
carries and answers `session-changed` without the POST when the session is
another user's than the page's: the draft shows "You're signed in as
another user now." with Reload only, the editor is read-only, the writer
is closed (the copy stays the first user's) and nothing is created again,
the unmount's retry included.

Abandoned draft copies (ADR-0014, decision 5 and «Уточнение 2026-10-28»,
«Уточнение 2026-10-29»; ticket offline-resilience/06). The draft restores
only the newest record of `draft:<draftId>` that applies. The other
records it read and did not apply are abandoned: other tabs' records of the
same `?draft=`, records of another schema version (`applyLocalCopies` skips
them) and records without the draft's fields. Every record read is
probed first (`isLocalCopyReadable`: a Y.Doc of its own, as the restore
makes), the older ones the restore loop never reaches too, whatever their
schema version: a record Yjs cannot read whole is rejected and deleted by
`adopt`, with no choice, and is never offered as a copy that could only be
refused. Only readable records that were not applied are abandoned. The
record the page restored is not abandoned: its text is in the editor and
goes into this draft's document, a copy of it would double the text in two
documents. The abandoned records are held by a writer of their own in the
draft effect (`keep`; key `draft:<draftId>`, a `pageId` of its own, never
attached, never writes), not by the draft's writer: that writer's
`collect` and `discard` would reach the draft's own record. None of them
is applied to the draft's Y.Doc or sent in its `POST /documents`.
`DocumentSave` carries `hasAbandonedDraftCopy` (false while the page is
signed out, or the session is another user's: draft or connection status
`session-changed`), `abandonedCopyStatus`, `saveAbandonedCopy` (a second
`useSaveAsCopy`, on that writer) and `discardAbandonedCopy`. `SaveStatus`
shows the choice beside the draft's status, and after the document exists
too (a draft brought back from its copy is created at once, and the choice
must stay): "Unsaved changes from another tab or an earlier version of
this draft." with "Save as a copy" and "Discard changes" in a
`role="group"` named "Changes from another tab". Their accessible names
are "Save as a copy of changes from another tab" and "Discard changes from
another tab" (the visible text begins the name), because the page's own
copy can show its "Save as a copy" and "Discard changes" beside them on a
final status; that pair is a group named "Changes of this page"
(`StatusView`, whenever it has either button). The hint and "Saving a
copy…" sit in a persistent `role="status"` span, the error texts in a
persistent `role="alert"` span of the same group; then the
statuses of Save as a copy as for a document's copy ("Saving a copy…",
"Couldn't save the copy" with the same button, "This copy can't be saved."
with Discard changes only, "You're signed in as another user now." with
Reload only). Save as a copy makes "Copy of <title>" ("Copy of Untitled"
without a heading) with a draft id of the copy's own and opens it
(`router.push`; an in-app navigation fires no `beforeunload`); the
records it was built from are deleted, each while its `revision` is as
read, and a record another tab wrote to since is neither in the copy nor
deleted (`collect` answers `none` if none is left, and the choice goes).
Discard changes deletes the same records under the same condition and
does not reload: the draft is the page's own and goes on; focus goes to
the editor if it was lost with the buttons. Left while the copy is
created, the page only deletes the records.

Creating a document (ADR-0010, decision 6; ticket collaboration/03, its
«Решения»). There is no autosave, no `PATCH` and no 409 any more. On
`/documents/new` `DocumentSaveProvider` builds the page's Y.Doc from
`NEW_DOCUMENT` (`documentContentToYXmlFragment`), or from the draft's
local copy after a reload (see "Draft copies"), and
`NewDocumentWorkspace` binds the editor to it once it is built
(`collaboration: { document, onContentError }`, so undo is Yjs's there
too). The first change of the Y.Doc, a template included, calls the
server action `documentCreateAction({ state, draftId }, userId)` at once, no
pause: `encodeCollaborationState(Y.encodeStateAsUpdate(doc))` and the
draft's key — `?draft=` when it is a UUID, else a UUID the page makes
(`NewDocumentEditorPage`); the provider keeps the first one for its life,
so a repeat after a lost answer (Retry, the next change, the unmount's
send) gets the same document back (200) instead of a second one. The
action returns `created` (201 → `true`, 200 → `false`). A 200 while no
earlier create of the page ended uncertainly (an error or a lost answer)
means another Y.Doc holds the key — the same `?draft=` opened again by
Back, Cmd-click or a copied tab — so the page takes a new key
(`crypto.randomUUID()`) and creates its own document at once. A 200 after
an uncertain create may be the page's own document: it connects, and once
created the provider has its Y.Doc's client id (the client of the blank
title and paragraph every create carries) in `knownClientIds`, so a room
built from another Y.Doc stops the page with "This document was reloaded
elsewhere" + Reload instead of merging a second copy of the text; the action checks
the payload and the answer with the shared Zod schemas and adds the
session through `requestApiWithSession` (401 → `/session-expired`); the
browser gets only `{ id, version, createdAt, updatedAt }`. One request at
a time; changes made while it is out stay in the Y.Doc. Until a
connection exists the provider counts this tab's changes in
`pendingChanges` itself, and the answer confirms those the request
carried. Then `history.replaceState` moves the URL to `/documents/<id>`
(the App Router syncs the URL without a navigation, so the page, the
editor and the caret stay; `router.replace` would render the `[id]` page
and start the editor over; an answer that comes back after the page was
left moves nothing), and the same Y.Doc connects to the room: its sync
step 2 carries what the request did not, and closing the tab asks while
that is neither acknowledged nor in a written local copy (see "Local
copies" above; `hasUnconfirmedChanges` counts before the first sync too). A failed create is not retried by itself: the next change or
Retry sends the whole Y.Doc again, and unmounting after a failure sends
it once more (best effort). The top bar's `SaveStatus` is a
`role="status"` region; before the document exists it shows nothing,
"Saving…", "Couldn't save" + Retry (a failed create, or `not-sent`: the
action could not read the session's user), "This document is too large
to save" (413, or a state over the limit refused before sending), "This
document can't be saved" (422) or "You're signed in as another user
now." + Reload (`session-changed`). Closing the tab asks while one of
those five stands and the draft's local copy is not written; with a
written copy it does not ask, since the next page brings the draft back
(see "Draft copies"). Once the document exists it is the connection's status,
with "Saving…" in place of "Connecting…" until the first sync on the
page that created it. A connection refused for good makes the editor
read-only, as on a stored document. The status's Reload goes through
without the browser's "Leave site?": it calls the provider's
`reloadWithoutPrompt`, which sets a flag that lets one `beforeunload`
through (then clears it, so a reload stopped midway still asks on the
next close), then reloads. `DraftBadge` shows "Draft" until the document
exists; the draft's status bar then shows "Created just now", no
version. Server actions accept bodies up to 2 MB
(`experimental.serverActions.bodySizeLimit` in `next.config.ts`), matching
the backend's limit. `document-schema-sync.test.ts` builds a real editor and
checks that its node and mark types equal `DocumentNodeType` /
`DocumentMarkType` (shared, the lists the content schema is built from) and
that `getJSON()` of every block and mark passes
`documentContentValidationSchema`: a new extension must change both.

Roles in the editor (ADR-0008; ticket sharing/03, its «Решения»). The page
passes the document's `access` to `DocumentSaveProvider`, which carries it
in its context (`/documents/new` passes `owner`), and keys the provider by
`<id>:<access>`, so a soft navigation that brings another role recreates
the connection and the editor. A `viewer` gets a
read-only editor (`DocumentWorkspace`'s `isEditable`: Tiptap `editable:
false`, `aria-readonly`, `tabindex="0"` so the reader's selection, which
presence shares only while the editor has focus, reaches the others, no formatting toolbar, no "Untitled" / "Start
writing" hints, before mount either), "View only" (`ViewOnlyBadge`) where
`SaveStatus` would be, and sends no change: its connection only receives
(the server closes a viewer with 4000 when its message holds anything
the room lacks). An `editor` works as the owner does, without Share. The owner's
Share button (`ShareDialog`, shadcn `Dialog`; on `/documents/new` it
appears once the first edit created the document) opens the sharing
dialog: it loads `GET /documents/:id/sharing` on every opening, "Anyone
with the link" (`Switch`: `PUT` with "Can view"; turning it off asks in an
`AlertDialog`, then `DELETE`), the link's role (`Select`), the absolute
link (`window.location.origin` + `getSharePath`) with "Copy link",
"Reset link" behind an `AlertDialog`, and the members with a role `Select`
and "Remove" (no confirmation; "Only you have access" when there are
none). The dialog's grid column is `minmax(0,1fr)` and it hides horizontal
overflow, so a long email truncates (whole address in `title`) instead of
pushing the controls out; the role list and the `AlertDialog`s share its
`z-50` and sit above it by portal order in `body`. One change at a time: while a request is in flight every control
that changes the sharing, and "Copy link" (the link may be about to stop
working), is `aria-disabled` and ignored, the notice line says "Saving…"
(no other notice replaces it until the request is back), and the dialog
shows only what the backend answered (no optimistic update). The request state, the error and the notice live in
`ShareDialogRoot`, outside the content Radix unmounts: reopening during a
request shows "Saving…" and loads after it settles, and a refusal that
came back while the dialog was closed shows on the next opening. The
error (`role="alert"`) and the notice line (`aria-live`: "Saving…",
"Copied", "Removed <email>", "Link reset…") sit outside any `aria-busy`
and render each message in a node keyed by a counter, so a repeated
message is read out again. Focus: the dialog takes it on open, the switch
once loaded (and after "Try again"); after Remove the list's heading, if
focus was on that row's button. The
server actions (`documentSharingGetAction`, `shareLinkUpdateAction`,
`shareLinkDeleteAction`, `shareLinkRegenerateAction`,
`documentMemberUpdateAction`, `documentMemberDeleteAction`) go through
`requestDocumentSharing` (`frontend/src/packages/documents/libs/helpers/`):
ids checked as UUIDs, the answer against the shared schema, `joinedAt`
kept on the server, a 401 to `/session-expired?next=/documents/<id>`. The
sidebar's Recent lists the user's own and shared documents (ADR-0013); a
shared document open in the editor and not among them is added on top as
the current item.

Spaces on the Documents screen and in the editor (ADR-0020; ticket
spaces/04; `frontend/src/packages/spaces/`, `libs/components/spaces-nav/`,
`libs/components/move-documents-dialog/`, `get-documents-place.helper.ts`).
The owner's part; a space the user was invited to and sharing are "Space access in the interface"
below.
Server actions (`documentsMoveAction`, `spaceCreateAction`,
`spaceRenameAction`, `spaceDeleteAction`, `spaceFolderCreateAction`,
`…RenameAction`, `…DeleteAction`) go through `requestSpaces`: ids checked as
UUIDs, bodies and answers with the shared schemas, a 401 to
`/session-expired?next=`, the 409 `SpaceErrorCode`s and 404/403/422 to
reasons, a call that never reached the backend is `unreachable`. The page
reads `GET /spaces` once per render (`getSpaces`). The sidebar's "Spaces"
section (`SpacesNav`, under Trash, on the Documents screen and in the
editor) lists the user's spaces as links to `/?space=<id>`, a button with
`aria-expanded` opens a space's folders (`/?space=<id>&folder=<id>`), the
current place has `aria-current="page"`, "New space" and each place's "…"
menu create, rename and delete (the owner; a non-empty space is refused by
the backend and the refusal is explained, deleting a folder warns that its
documents go to the space root). A place screen is "All documents" with
`space` / `folder` in the URL after `view` (`getDocumentsPath`:
`tab`, `view`, `space`, `folder`, `q`, …; read by `getDocumentsQuery`, kept by
filters, sort, search, view and pages, dropped by the tab links); the
heading is the space's or folder's name (a folder shows its space as a
link). `space` / `folder` are the list's baseline, not a filter: the count
reads "N documents" and `hasDocumentsFilters` ignores them, and an empty
place has its own empty state ("This space is empty" / "This folder is empty",
with "New document"). A place the user does not own any more is redirected
to the screen without it (`getDocumentsPlace`). "Move to…" (selection
bar, row and tile "…" menus, the editor's options menu on a stored
document) opens `MoveDocumentsDialog` (places with a search: "No space",
spaces, folders); one `POST /documents/move` for the selection, then
`router.refresh()` in a transition and a toast with Undo (8 s), which sends
each document back to its previous place (grouped by place, so a mixed
selection takes several requests); while a request is out the screen is
locked as for archive actions and the dialog does not close. A 404, 403 or
409 is a toast per reason and refreshes the list. "Space" is a table column
(`DOCUMENTS_COLUMNS`, shown by default, after "Access"; a cookie written before
it reads as before with the column shown), the place with a link to its
screen, empty for a document in no space. The editor's breadcrumbs read
"Documents › Space › Folder ›" with links to those screens.

Space access in the interface (ADR-0020, decision 4; ticket spaces/05;
`frontend/src/libs/components/space-share-dialog/`, `frontend/src/_pages/space-invite/`,
`frontend/src/packages/spaces/`). "Share space" (`SpaceShareDialog`, a shadcn
`Dialog`, for the owner only) opens from the space's "…" menu in the sidebar
("Share") and from the "Share" button in the header of the space's screen
(`SpaceShareButton`); it is mounted to open, so every opening reads
`GET /spaces/:id/sharing` (`spaceSharingGetAction`), and it is built as the
editor's Share dialog: "Anyone with the link" (`Switch`; turning off asks in
an `AlertDialog`), the link's role (`Select`), the absolute link
(`window.location.origin` + `getSpaceInvitePath`, `/space-invite/<token>`) with
"Copy link", "Reset link" behind an `AlertDialog`, and the members with a role
`Select` and "Remove". Remove asks first: the member loses access to every
document of the space except those shared with them separately. One change at
a time: while a request is out every control that changes the sharing, and
"Copy link", is `aria-disabled` and ignored, the notice line says "Saving…",
the dialog does not close (Escape and the close button are ignored), and it
shows only what the backend answered; a refusal (`member-limit`, 403, 404) is
in a `role="alert"` and changes nothing. Focus: the dialog on open, the switch
once loaded, the list's heading after Remove. The server actions
(`spaceShareLinkUpdateAction`, `…RegenerateAction`, `…DeleteAction`,
`spaceMemberUpdateAction`, `…DeleteAction`) go through `requestSpaces`, which
checks every id as a UUID, and `member-limit` is a reason of its own.
`/space-invite/[token]` (`AppRoute.SPACE_INVITE`, signed-in in
`APP_ROUTE_ACCESS`: a signed-out visitor goes to `/sign-in?next=`) is a server
component built as `/share/[token]`: it joins at once, `joinSpaceLink`
(`POST /space-links/:token/join`), only when `Sec-Fetch-Site` is
`same-origin` or `none` and redirects to `/?space=<id>`; `cross-site`,
`same-site` and no header get "You've been invited to a space" with "Open
space", a form posting `spaceLinkJoinAction` (token bound on the server and
checked again against the 43-character shape; Next's Origin check guards it);
a 404 is "This link no longer works" with status 200; a 401 goes to
`/session-expired?next=/space-invite/<token>`. A member's view: `GET /spaces`
also answers the spaces the user was invited to, and `SpacesNav` lists them
with `title` "<name> · shared by <owner>", with folders, but without the "…"
menus and "New folder"; their screen (`/?space=<id>`) opens as for the owner,
without "Share" and with "Shared by <owner>, can view / can edit" beside the
count; "Move to…" lists only the user's own spaces (`getMovePlaces`), and
the backend already refuses the rest. A document the member reads carries its
place in the lists and in `GET /documents/:id`; a user who is only a member of
the document gets none. The editor's Share dialog marks a member whose role
comes in part from the space: "Via <space>", with a line that says "Remove"
takes away only the role given there (`directRole`), and a member with no
direct role has no "Remove" at all ("Access comes from the space; remove them
there"). "Move to…" warns before the request when a source space has members
(`spaceSharingGetAction` of each source space, read when the dialog opens): "N
people have access to “<space>” and will lose access to the moved documents,
except those shared with them separately", not shown for a move inside the
same space or into the same one, and a cautious line when the members could
not be read. Losing access: an open editor gets the existing final status
`access-revoked` (4403, "Save as a copy" for a local copy, ADR-0014); an open
space screen loads again to the screen without the space (the stale-place
redirect of `getDocumentsPlace`, as for a deleted space).

Archive and Trash in the editor (ADR-0011, decisions 6 and 9; ticket
archive-and-trash/03, its «Решения»). Server actions
`documentsArchiveAction`, `documentsUnarchiveAction`,
`documentsTrashAction`, `documentsRestoreAction` and
`documentsPurgeAction` (`frontend/src/packages/documents/`, each `(ids,
next?)`) go through `requestDocumentLifecycle` (`libs/helpers/`): the ids
checked with `documentBulkValidationSchema` (shared) before any request,
`POST /documents/<route> { ids }` through `requestApiWithSession` (a 401
to `/session-expired?next=<next>`), and the answer `{ status: "success"
}` or `{ status: "error", reason, message }`, `reason` being `invalid`
(the schema, 413, 422), `not-found`, `forbidden`, `conflict` (409) or
`error`. The page passes `isArchived` and `isTrashed` (from `archivedAt`,
`trashedAt`) to `DocumentSaveProvider`, and `isTrashed` to
`EditorTopBar`. There "More options" is `DocumentOptionsMenu` (shadcn
`DropdownMenu`): only the owner's opens, with Archive (Unarchive on an
archived document) and Move to Trash; a member's, and a new document's
before its first edit, stays `aria-disabled` with no menu. Archive and
Unarchive set the provider's `isArchived` (`setArchived`; a new
`isArchived` prop from the page wins again) and toast "Document archived"
/ "Document unarchived", with no `router.refresh()`: on the page that
created the document (still the `/documents/new` route) a refresh renders
the `[id]` page in its place, with a new connection. Move to Trash asks nothing (the owner's decision): it
first awaits the provider's `waitForSavedChanges()` — the room's ack of
every change of this tab (`saved`), or a final status (`final`), both of
which trash it, at most 10 s; past that (`timeout`) it toasts "Your latest changes aren't saved yet…" and trashes nothing,
since trashing closes the room with 4410 and a change still on its way
would be lost; leaving the page releases the wait at once and nothing is
trashed —, then trashes, `router.push("/")` (only while the page is still
open) and toasts "Moved to Trash" for 8 s with Undo (one toast, id
`trash:<id>`, "Moving to Trash…" while it waits) (`documentsRestoreAction` of that id, then
`router.refresh()`). One request at a time: the button is
`aria-disabled` and the menu shut meanwhile; a refusal is
`toast.error(message)`. An archived document shows `ArchivedBadge`
("Archived") after the breadcrumb, to members too, and is edited as
usual. 4410 is the final status `trashed`, "This document was moved to
Trash.", with Reload for the owner only (a member's reload is a 404).
After Restore the editor takes the focus as it mounts (`requestTextFocus`,
`autofocus`): the button that held it is gone.
A document in Trash (only its owner gets it from `GET /documents/:id`)
keeps `DocumentSaveProvider` (the sidebar needs it) with `isTrashed`, so
no connection is made (its ticket would be a 404); once Restore's
`router.refresh()` brings it back the provider connects and the editor
mounts in place of the static text. The top bar
shows only the breadcrumb; under it `TrashedDocumentBanner`, a region
named "Document in Trash": "This document is in Trash. It will be
deleted forever on <date>." (`getTrashDeletionLabel`: today plus
`getTrashPurgeDays` (`frontend/src/libs/helpers/`: UTC calendar days to
`trashedAt` + `DOCUMENT_TRASH_RETENTION_DAYS`, never below 0), a UTC date
like the editor's other dates, so today's date once the deadline has
passed and the hourly purge has not yet run; the Trash list counts the
same days), Restore (`router.refresh()`) and Delete forever behind an
`AlertDialog`, which purges and goes to `/?tab=trashed` (`TRASH_PATH`,
the Documents screen's Trash tab).
The text is `PendingDocumentWorkspace`, read-only. Toasts are sonner's
(`Toaster` in `app/layout.tsx`).

In tests, jsdom cannot type into
`contenteditable` or measure a selection: they set the selection and insert
text through editor commands (the instance is on the editable root,
`element.editor`) and stub `Range.getClientRects` and
`document.elementFromPoint`.

## Linting & formatting

Two ESLint configs coexist:

- **`eslint.config.js` (root, flat)** — runs over _all_ packages when you run
  `pnpm lint`. Typed linting is enabled
  (`project: ["./tsconfig.json", "./*/tsconfig.json"]`), so any new file must
  be covered by a package tsconfig's `include`. The main config block carries
  `files: ["**/*.ts", "**/*.tsx"]` — without it, flat config matched only the
  `backend/**` override and every other package was silently skipped. Ignored:
  `frontend/src/libs/components/ui/**` (vendored shadcn) and `**/.agents/**`
  (vendored skills).
- **`frontend/eslint.config.mjs`** — `eslint-config-next` (core-web-vitals +
  typescript), applied by the frontend's own `lint` script, which the root
  `pnpm lint` runs after the root config (`eslint … --fix && pnpm --filter
@driftless/frontend lint`; the frontend run does not fix), so the gate
  and every `pnpm lint` fail on its errors. It ignores `.agents/**` as the
  root does. It carries `eslint-plugin-react-hooks`' React Compiler rules
  (`react-hooks/refs`, `immutability`, `rules-of-hooks`, …) although the
  compiler is not enabled in `next.config.ts`: no `ref.current` read during
  render, no assignment to a value from `useState` (mutable data that
  nothing renders, such as `DocumentSaveProvider`'s pending-change counts,
  goes in a `useRef`), and a helper named `use…` is a hook. Its one
  warning, `react-hooks/incompatible-library` on react-hook-form's
  `watch` in the sign-up form, is expected: the compiler would skip that
  component; a warning does not fail the run.

Root rules that bite most often:

- Interfaces must be `PascalCase` **prefixed with `I`**; type aliases
  `PascalCase`.
- `@typescript-eslint/no-explicit-any`: **error**.
- `explicit-member-accessibility`: explicit modifiers required on class members.
- `import/order`: alphabetized, **no blank lines between groups**.
- `no-console` warns except `console.warn` / `console.error`.
- Double quotes, semicolons, Prettier as an ESLint rule.
- `backend/**` relaxes the explicit-return-type rules.

Prettier: `printWidth: 80`, `trailingComma: "all"`, `arrowParens: "always"`,
2-space indent, LF.

## Working agreements for AI sessions

- Keep this file in sync: when the stack, conventions, or structure change,
  update `CLAUDE.md` in the same change.
- Put types/contracts shared between frontend and backend in
  `shared/src/index.ts` and import them via `@shared/*`.
- Match existing style (double quotes, semicolons, arrow functions) — run
  `pnpm lint` and `pnpm prettify` before committing.
- `frontend/README.md` is still the stock `create-next-app` text; don't treat
  it as project documentation.
- The frontend carries agent skills from
  [`vercel-labs/agent-skills`](https://github.com/vercel-labs/agent-skills) in
  `frontend/.agents/skills/`, symlinked into `frontend/.claude/skills/` and
  pinned in `frontend/skills-lock.json`. Add or update them with
  `pnpx skills add <repo>` from `frontend/`, never by editing the vendored
  files. `vercel-react-best-practices` and `web-design-guidelines` are the two
  that apply to everyday work here.
