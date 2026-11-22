# Code story — web-publishing

Kind: epic · Epic: web-publishing · Language: en

## Start

Before this epic, Driftless never sent a byte of a document to anyone without an account: every read went through a session and the rights of an owner or a member. The epic lets an owner publish a snapshot of a document at an unguessable link that anyone can open, with no account and no membership. It adds a publications table, owner routes to publish, refresh and withdraw, guest routes that answer with one 404 for every refusal, a server-rendered page `/p/[token]`, a picture bridge, the owner's "Publish to web" section in Share, Trash toasts that say a publication was removed, and a "Published pages" list in settings. ADR-0029 (architecture decision record) fixes sixteen decisions for all six tickets. All six PRs are merged.

- Requirement: [Why, and the owner's decisions](spec.md)

## PR #278 · 01 — ADR-0029 and the prototype of the public page

### 1. Trash unpublishes for good, and the toast says so in fixed words

Code: `docs/adr/0029-web-publishing.md:77-82` · key lines: 79, 80

```md
**Тексты тостов (дословно).**

- один документ, публикация снята: «Moved to Trash and unpublished»;
- набор, снята хотя бы одна: «N documents moved to Trash, M unpublished» (N ≥ 2, 1 ≤ M ≤ N), например «3 documents moved to Trash, 1 unpublished»;
- ни одной снятой: тексты как сейчас — «Moved to Trash» и «N documents moved to Trash»;
- Undo остаётся (8 секунд, как сейчас) и возвращает документ из Корзины, **но не публикацию**; тост не обещает обратного.
```

- What it does: fixes the exact toast texts for moving a document, or a set, to Trash when a publication was removed, keeps the old texts when none was, and says Undo brings the document back but not the publication.
- Why here: the ticket (item 5 of the work) asks for these texts to be written verbatim in the ADR, so ticket 05 does not invent them; the critic's objection 1 is why `POST /documents/trash` answers `{ unpublishedIds }`.
- Without it: the implementer of ticket 05 would choose the wording, and the front end would have no agreed answer from the trash route to tell which documents were published.
- Requirement: [Slice of work, item 5](.scratch/web-publishing/issues/01-adr-и-прототип-публичной-страницы.md#срез-работ)
- Risks and test gaps: documents only, nothing runs; tickets 02 and 05 hold the tests of the route and the toast. The same ADR records that the server-rendered page needs 16 editor files to import from `@tiptap/core` instead of the `"use client"` module `@tiptap/react`; ticket 04 does it.

## PR #280 · 02 — Owner's backend: publications table, snapshot, Trash with `unpublishedIds`, switch

### 2. A publish holds the document FOR KEY SHARE, Trash holds FOR UPDATE

Code: `backend/src/packages/document-publications/document-publication.repository.ts:37-57` · key lines: 48, 49, 50

```ts
    const query = executor
      .select({
        content: documentModel.content,
        isMember: sql<boolean>`exists (select 1 from ${documentMemberModel} where ${documentMemberModel.documentId} = ${documentModel.id} and ${documentMemberModel.userId} = ${userId})`,
        isOwner: sql<boolean>`${documentModel.ownerId} = ${userId}`,
        title: documentModel.title,
        trashedAt: documentModel.trashedAt,
      })
      .from(documentModel)
      .where(eq(documentModel.id, documentId))
      .limit(1);
    const [row] = lock
      ? await query.for("key share", { of: documentModel })
      : await query;

    if (row === undefined || !(row.isOwner || row.isMember)) {
      return null;
    }

    return row;
  }
```

- What it does: reads the document with the caller's standing and, when `lock` is set, `FOR KEY SHARE`; null for a missing document or one the caller neither owns nor is a member of.
- Why here: the ticket (item 4) prescribes `FOR KEY SHARE` for `PUT` so the room's ordinary write is not blocked, while the move to Trash takes `FOR UPDATE`. Why `KEY SHARE` rather than `SHARE` is the ticket's decision; the reason is not recorded beyond that.
- Without it: a publish and a trash could interleave and leave a publication on a document in Trash.
- Requirement: [Slice of work, item 4](.scratch/web-publishing/issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: the test of both orders simulates the trash transaction by hand (`SELECT … FOR UPDATE`, then UPDATE); it does not run `DocumentService.trash` while a real publish waits. In the same transaction as the lifecycle UPDATE, `DocumentService.trash` deletes the publications and returns the ids that had one, which is the `unpublishedIds` of the answer.

## PR #282 · 03 — Guest backend: `GET /published/:token`, address limit, one 404

### 3. A picture is served only when four checks agree

Code: `backend/src/packages/document-publications/published-document.service.ts:157-182` · key lines: 159, 176

```ts
    if (
      publication === null ||
      !getDocumentAttachmentIds(publication.content).includes(
        attachmentId.toLowerCase(),
      )
    ) {
      return null;
    }

    const row = await this.repository.findAttachment(
      {
        attachmentId: attachmentId.toLowerCase(),
        documentId: publication.documentId,
      },
      this.database.client,
    );

    if (
      row === null ||
      row.kind !== AttachmentKind.IMAGE ||
      !isImageType(row.contentType)
    ) {
      return null;
    }

    return row;
```

- What it does: refuses a picture unless the snapshot names its id (`getDocumentAttachmentIds`), the row belongs to the publication's own document, its `kind` is `image` and its stored type is in the picture list.
- Why here: the ticket's slice 3 lists these conditions; the stored type was found by the bytes at upload (ADR-0022).
- Without it: a guest could read any attachment of the document, a file or an SVG, or another page's picture by guessing ids.
- Requirement: [Slice of work, item 3](.scratch/web-publishing/issues/03-гостевые-маршруты-backend.md#срез-работ)
- Risks and test gaps: the type is the stored one, not re-read from the file at request time. Tests cover a foreign picture, one not in the snapshot, a text file and an SVG; review noted that the `kind` and type checks are not each tested alone.

### 4. Only the address bucket refuses

Code: `backend/src/packages/document-publications/published-document.service.ts:204-227` · key lines: 210, 223

```ts
  private spend(
    addressLimiter: RateLimiter,
    clientAddress: string,
    token: string,
  ): void {
    if (!addressLimiter.take(clientAddress)) {
      throw new RateLimitedError(addressLimiter.retryAfterSeconds);
    }

    this.processLimiter.take();

    if (!this.tokenLimiter.take(token)) {
      const now = this.now();

      if (
        this.tokenWarnedAt === null ||
        now - this.tokenWarnedAt >= WINDOW_MS
      ) {
        this.tokenWarnedAt = now;
        console.warn("Published pages: a page's token bucket is empty");
      }
    }
  }
}
```

- What it does: spends the client address's bucket and throws `RateLimitedError` when it is empty; the process bucket and the token bucket only count, and an empty token bucket writes one fixed warning a window.
- Why here: the ticket and ADR-0029 decision 8 say only the address bucket refuses, so that forging addresses cannot switch a page off; the warning text carries no token.
- Without it: either a script could exhaust a token's or the process's bucket and take a published page down, or nobody would be told.
- Requirement: [What happens](.scratch/web-publishing/issues/03-гостевые-маршруты-backend.md#суть)
- Risks and test gaps: the address is the client's word unless a trusted proxy sets it (ADR-0024's accepted limit). The warning is per service instance. Ticket 06 later sends a flood to prove the warning.

## PR #284 · 04 — Guest page `/p/[token]`, picture bridge, `noindex`, service worker

### 5. The server page can import the editor's extensions only from @tiptap/core

Code: `frontend/src/_pages/document-editor/libs/extensions/callout.extension.ts:1-5` · key lines: 5

```ts
import {
  CALLOUT_VARIANTS,
  type DocumentCalloutVariant,
  DocumentNodeType,
} from "@shared/index";
```

- What it does: takes `Editor`, `mergeAttributes` and `Node` from `@tiptap/core`, which holds no `"use client"` marker, instead of `@tiptap/react`. The same swap was made in the other extension files.
- Why here: ADR-0029's prototype showed the page builds as a server component only after these value imports change; a server component cannot take values from a client module.
- Without it: `next build` fails, and the page would have to be a client page that hydrates a 955 KB document.
- Requirement: [Slice of work, item 1](.scratch/web-publishing/issues/04-публичная-страница-и-мост-картинок.md#срез-работ)
- Risks and test gaps: only value imports were changed, no type import. The build and the editor tests prove it compiles; nothing proves a future extension keeps the rule.

### 6. The page reads the backend with no session, and a bad token never reaches it

Code: `frontend/src/packages/document-publications/api/get-published-page.ts:39-66` · key lines: 44, 50, 54

```ts
  async (token: string): Promise<PublishedPageResult> => {
    if (!isPublishedToken(token)) {
      return { status: "not-found" };
    }

    const result = await requestApi(getPublishedApiPath(token), {
      method: "GET",
      headers: await getClientAddressHeaders(),
    });

    if (result.status === "error") {
      if (result.statusCode === HTTP_NOT_FOUND) {
        return { status: "not-found" };
      }

      if (result.statusCode === HTTP_TOO_MANY_REQUESTS) {
        return { status: "rate-limited" };
      }

      throw new Error(result.message);
    }

    const page = publishedDocumentValidationSchema.safeParse(result.data);

    if (!page.success) {
      throw new Error(GENERIC_ERROR_MESSAGE);
    }

```

- What it does: checks the token's shape, asks `GET /published/:token` through `requestApi` with only the client-address header, maps 404 to `not-found` and 429 to `rate-limited`, throws for anything else, and checks the answer with the shared schema.
- Why here: the ticket names `getPublishedPage` and its files; the choice of `requestApi` over `requestApiWithSession` is in its acceptance criteria.
- Without it: with `requestApiWithSession` the session cookie would turn into an `Authorization` header and the page would depend on who looks at it; a wrong-shaped token would cost a backend request.
- Requirement: [Slice of work, item 2](.scratch/web-publishing/issues/04-публичная-страница-и-мост-картинок.md#срез-работ)
- Risks and test gaps: the tests stub `fetch`, not a real backend; the 429 page status (200) is the ADR's decision and was held only by a unit test, not seen in a browser.

### 7. The picture bridge sends no credential

Code: `frontend/src/libs/packages/file-bridge/file-bridge.package.ts:109-134` · key lines: 109, 131

```ts
  for (const [name, value] of Object.entries(anonymousHeaders ?? {})) {
    sent.set(name, value);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DOWNLOAD_HEADERS_TIMEOUT_MS);

  let upstream: Response | { status: "unauthorized" };

  try {
    const init = {
      method: "GET",
      headers: sent,
      signal: AbortSignal.any([request.signal, controller.signal]),
    };

    // A route with no session (a published page's picture, ADR-0029): the
    // cookie is never read and no Authorization goes to the backend.
    upstream =
      anonymousHeaders === null
        ? await requestApiStreamWithSession(path, init)
        : await requestApiStream(path, init);
```

- What it does: adds the caller's own headers (the client address) to the backend request and, when they are given, uses `requestApiStream`, which reads no cookie and sets no `Authorization`, instead of the session variant.
- Why here: the ticket names `file-bridge.package.ts` as the base of the bridge; the `anonymousHeaders` option is this change's own and its reason is not recorded beyond the ticket's "no session".
- Without it: the guest bridge would read the session cookie and send a Bearer token to a route that must be the same for everyone.
- Requirement: [Slice of work, item 5](.scratch/web-publishing/issues/04-публичная-страница-и-мост-картинок.md#срез-работ)
- Risks and test gaps: the bridge test uses a real `node:http` server. A 304 through the bridge (`If-None-Match`) was not exercised.

## PR #286 · 05 — Owner's interface and the switch on by default

### 8. The Trash toast names what Trash took away

Code: `frontend/src/libs/helpers/get-trash-message.helper.ts:5-15` · key lines: 7, 13

```ts
const getTrashMessage = (count: number, unpublishedCount: number): string => {
  if (count === 1) {
    return unpublishedCount > 0
      ? "Moved to Trash and unpublished"
      : "Moved to Trash";
  }

  return unpublishedCount > 0
    ? `${count} documents moved to Trash, ${unpublishedCount} unpublished`
    : `${count} documents moved to Trash`;
};
```

- What it does: builds the toast text from the number moved and the number of ids the Trash answer listed in `unpublishedIds`.
- Why here: the ticket names the editor's menu and the Documents provider for these toasts; the texts are ADR-0029's, decision 9, verbatim.
- Without it: the owner would not learn that moving a document to Trash also killed its public link.
- Requirement: [Slice of work, item 3](.scratch/web-publishing/issues/05-интерфейс-владельца-и-включение.md#срез-работ)
- Risks and test gaps: Undo restores the document, not the publication; the toast does not say that. A Trash answer body that cannot be read counts as zero unpublished.

## PR #288 · 06 — Epic verification: process test, `pnpm e2e:web-publishing`, `CLAUDE.md`

### 9. The second guard of Trash is tested by writing the row around the API

Code: `backend/src/packages/document-publications/web-publishing-process.test.ts:881-901` · key lines: 886, 899

```ts
    "a publication row of a document in Trash, put in by hand, is still a 404 (the second guard)",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);

      expect((await trash(owner, [page.documentId])).status).toBe(200);

      const token = Buffer.from(
        crypto.getRandomValues(new Uint8Array(32)),
      ).toString("base64url");

      tokens.add(token);
      await database.client.insert(documentPublicationModel).values({
        documentId: page.documentId,
        token,
        title: page.title,
        content: { type: "doc", content: [{ type: "paragraph" }] },
        contentHash: "0".repeat(64),
      });

      await expectNotFound(await getPage(token));
```

- What it does: moves a document to Trash, which deletes its publication, then inserts a publication row for it directly in the database and expects the guest route to answer the one 404.
- Why here: ticket 03's review handed this debt to ticket 06: the route's `trashed_at is null` condition in `findLiveByToken` is what this test holds.
- Without it: removing `trashed_at is null` from `findLiveByToken` would leave a hand-made row readable and no test would fail, since the API never produces such a row.
- Requirement: [Slice of work, item 1](.scratch/web-publishing/issues/06-проверка-эпика.md#срез-работ)
- Risks and test gaps: the test does not run the other direction (a live publication of an active document with the condition removed is still 200 by the other tests).

### 10. A flood from many addresses is all 200 and makes one warning

Code: `backend/src/packages/document-publications/web-publishing-process.test.ts:997-1032` · key lines: 1002, 1017

```ts
    "a flood for one token from different addresses is all 200 and makes one warning",
    async () => {
      const owner = await signUp("owner");
      const page = await createDocument(owner);
      const publication = await publish(page);
      // The bucket refills evenly (10 a second), so the 601st request must
      // come within moments of the first: batches in parallel. 14 addresses
      // of 57 stay under the address limit of 60.
      const addresses = Array.from(
        { length: 14 },
        () => `flood-${crypto.randomUUID()}`,
      );
      const total = 798;

      for (let start = 0; start < total; start += 133) {
        const statuses = await Promise.all(
          Array.from({ length: 133 }, async (_, offset) => {
            const response = await getPage(
              publication.token,
              addresses[(start + offset) % addresses.length],
            );

            await response.arrayBuffer();

            return response.status;
          }),
        );

        for (const status of statuses) expect(status).toBe(200);
      }

      await waitFor(() =>
        backend.output.join("").includes(TOKEN_BUCKET_WARNING),
      );
    },
    TEST_TIMEOUT * 2,
```

- What it does: sends 798 requests for one token from 14 addresses in parallel batches, expects every answer to be 200, then waits until the process output holds the token-bucket warning.
- Why here: the ticket asks for 601 requests; the bucket refills 10 a second, so 601 spread over time never empties it. 798 in parallel batches does, and 57 per address stays under the address limit of 60.
- Without it: a script that forges addresses could switch a page off if the token bucket refused instead of warning; this is the only test that sends enough requests to see that it does not.
- Requirement: [Slice of work, item 1](.scratch/web-publishing/issues/06-проверка-эпика.md#срез-работ)
- Risks and test gaps: the test checks that one warning is printed (counted in `afterAll`), not that none is printed again after a window.

## 11. Seams between tickets

Each ticket handed something concrete to the next. Most handoffs arrived. Three small ones did not: the browser check of the 429 page, the browser check of a 304 through the bridge, and the "Saving…" line of the Share dialog were still not driven in a browser when ticket 06 ended, and review of ticket 06 recorded each as a low note.

- 01 → 04: the ADR's finding that the server page builds only with the editor's value imports taken from `@tiptap/core`; ticket 04 made the swap and the build passed with `/offline-shell` still static · done: yes
- 01 → 02: the fixed Trash answer `{ unpublishedIds }` and the toast texts · done: yes
- 02 → 03: the `document_publications` table, the snapshot and its token; the guest routes read them through `findLiveByToken` · done: yes
- 02 → 05: `{ unpublishedIds }` from `POST /documents/trash`, which the toast counts · done: yes
- 03 → 04: the guest routes with the one 404 and the 429 of the address bucket, read by `getPublishedPage` and the picture bridge · done: yes
- 03 → 06: the debt of a direct test of `trashed_at is null`, and the check that no comment text reaches a guest answer · done: yes
- 04 → 06: a run against the real backend and a browser: the backend was real, but the 429 page and a 304 through the bridge were not driven in a browser (the process test covers the backend's 429 and 304) · done: no — the browser 429 page and the bridge 304 stayed unchecked in a browser
- 05 → 06: the two AlertDialog confirmations and the "Saving…" state of the Share dialog, to be seen in a browser; the confirmations were seen, "Saving…" has no assertion · done: no — "Saving…" of the Share dialog is still held only by unit tests

## Summary

The epic is finished. An owner can publish a document from Share, refresh the snapshot or withdraw it, and a guest with no account opens `/p/<token>` as a server-rendered page with its pictures, or gets one identical 404. Trash removes the publication for good and says so in its toast, and `/settings` lists the owner's published pages. The switch `WEB_PUBLISHING_ENABLED` is on unless set to `"false"`. Only the client-address bucket can refuse a guest, so a script that forges addresses cannot take a page down. Review verified all six tickets with low notes only; three browser checks stay open as seams above.

## Check

- Ticket 01: a prototype build and Chromium timings recorded in ADR-0029; `pnpm lint`, `typecheck` and `test` exit 0.
- Ticket 02: backend tests exit 0, including both orders of the publish and Trash race; gate `fast` exit 0.
- Tickets 03 and 04: in-process and `node:http` tests, a production build with `curl -sI` for the headers, gate `fast`.
- Ticket 05: unit tests, the owner flow over HTTP against a throwaway backend, gate `fast`.
- Ticket 06: `web-publishing-process.test.ts` (9 tests) against a separate backend process, `pnpm e2e:web-publishing` exit 0 on ports 3200 and 3201, gate `fast` exit 0.
- Not verified: the 429 page and a 304 through the bridge in a browser, the "Saving…" line, the print view and a screen reader.

## Check yourself

1. Why can an empty token bucket not answer 429 while an empty address bucket can?
   - Answer: anyone can drain one token's bucket from many forged addresses, so refusing on it would let a script switch a page off. The address bucket is per caller.
   - Lines: `backend/src/packages/document-publications/published-document.service.ts:210-223`
2. A page is unpublished after a guest saw a picture's `ETag`. What does the guest's revalidation get?
   - Answer: a 404, because the 304 branch runs only after the publication, the snapshot and the picture checks passed.
   - Lines: `backend/src/packages/document-publications/published-document.service.ts:157-182`
3. Why does the test insert a publication row straight into the database for a document in Trash?
   - Answer: the API deletes the publication on Trash, so only a hand-made row shows that `findLiveByToken` itself refuses a trashed document.
   - Lines: `backend/src/packages/document-publications/web-publishing-process.test.ts:881-901`
