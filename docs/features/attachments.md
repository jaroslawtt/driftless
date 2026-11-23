# Attachments

> Attachments storage and API, lifecycle and the sweeper, the Next bridge, inserting attachments, and their verification. Moved out of the root `CLAUDE.md` unchanged; add new text about this area here.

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
uses a second one for avatars, "Own avatar" in `account.md`): the key is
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
