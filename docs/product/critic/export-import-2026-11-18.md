# Critic: export-import — 2026-11-18

Plan: `.scratch/export-import/spec.md`
Verdict: Split — ticket 06 carries both the text import and a new mechanism that writes attachments through the room, and the image path it relies on (`generateJSON` with the editor's rules) does not read images the way the spec assumes.

## Objections

### 1. The editor's parse rules, which the import reuses, drop every `<img>` and turn exported image blocks into nodes that point at the old document's files

Fact: `frontend/src/_pages/document-editor/libs/extensions/document-image.extension.ts:80-84` says the image node "reads HTML only through its own data-\* attributes, so a pasted <img src=\"https://…\"> makes no node", and its parse rule at line 110 matches only `div[data-type="image"][data-attachment-id]`; the attachments repository looks a file up only inside the document of the address (`backend/src/packages/document-attachments/document-attachment.repository.ts:97`, `.where(eq(attachments.documentId, documentId))`); the spec says the import goes "→ `generateJSON` с `getDocumentExtensions` (те же правила, что у вставки)" (spec line 58), that "`data:`-картинка из HTML или DOCX грузится как вложение" (line 150), and that "импорт своего же HTML даёт тот же JSON" (line 124, acceptance criterion line 191).

Judgement: Run as written, `generateJSON` silently loses every Markdown image, every `<img src="data:…">` from HTML and every picture mammoth emits, so nothing reaches the placeholder-and-upload step. An exported HTML file re-imported comes back with image and file nodes holding the source document's `attachmentId`s; the new document cannot serve them, so they draw "File unavailable", and the round-trip test passes while the feature is broken. Ticket 05 needs an explicit DOM pre-pass before `generateJSON`: turn `<img>` and `div[data-attachment-id]` into placeholders that list the bytes to upload. The round-trip criterion should compare text and structure, with attachment ids replaced by new ones.

Owner decision: принято 2026-11-18 (стоящее решение владельца: замечание критика принимается).

### 2. Ticket 06 builds the text import and a new "write attachments through the room" mechanism in one ticket

Fact: spec line 175, ticket 06: "диалог, до 20 файлов, создание с `draftId`, перенос в пространство, вложения (заглушки, загрузка, замена через комнату), итог по файлам, офлайн выключен"; the replacement reuses the pattern of `sendAfterLeaving`, which today lives inside the React provider (`frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx:285`); Markdown images only arrive with the zip import of ticket 07 (spec line 176).

Judgement: The text-only import (dialog, create with `draftId`, move into a space, the per-file summary) is useful by itself, and it is plain glue over existing routes. Opening a room connection outside an editor page, editing the `Y.XmlFragment` without ProseMirror and handling 429 and quota refusals is a separate risk. In ticket 06 that risk can only be exercised by `data:` images from HTML, because Markdown pictures need ticket 07's zip. Cut ticket 06 into "text import" and "attachments through the room", and put the second after or together with ticket 07. Then the first import ships without waiting for the riskiest part.

Owner decision: принято 2026-11-18 (стоящее решение владельца: замечание критика принимается).

### 3. The concurrency limits of the set export are planned on a limiter that cannot count requests in flight

Fact: spec line 98: "одна выгрузка набора на пользователя одновременно (409) … 4 одновременно на процесс (503 с `Retry-After`) … Всё через `RateLimiter`"; `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts:11-15` describes `RateLimiter` as "One token bucket per key … `limit` to spend at once, refilled evenly, `limit` per window", and `backend/src/libs/packages/` holds no other limiter (only `rate-limiter` and `token-bucket`).

Judgement: A token bucket spends a token when a request starts and never gives it back when the stream ends. So it cannot say "one export of this user is still running" or "four are streaming now", and the `Retry-After` of the 503 has no basis. This is small: a counter released in the stream's `finally`, including on client abort, is enough. But it is new code that ticket 04 must name and test, not a reuse of `RateLimiter`.

Owner decision: принято 2026-11-18 (стоящее решение владельца: замечание критика принимается).

## Alternative

The same two branches, with the import branch cut differently: 05 parses Markdown and HTML into JSON with a DOM pre-pass that turns every `<img>` and `div[data-attachment-id]` into a placeholder and a list of bytes to upload; 06 is the text-only import with the dialog, `draftId`, the move into a space and the per-file summary (each image becomes "Image not imported: <name>"); 07 is DOCX and zip; a new 08 uploads attachments and swaps the placeholders through the room for every source; then the process test and e2e. The export branch stays as it is. The spec's plan is better only if the room write turns out to be trivial once the spike of ticket 01 has run. Nothing in the spec claims that.

## What the critic cannot know

There is no product analytics, so how many users would export or import, and how large their files and accounts are, is not known. The libraries (`fflate`, `mammoth`, `mdast-util-*`) were not installed or run here, so their output and their bundle size are unchecked; the spec leaves that to the spike of ticket 01. No tickets exist yet under `.scratch/export-import/issues/`, so the `Blocked by:` lines could not be checked, only the spec's table. The brief named no roadmap.
