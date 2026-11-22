# Code story — web-publishing 03: Backend гостя: `GET /published/:token` и картинки снимка, лимит адреса, единый 404

Kind: pr · Epic: web-publishing · Ticket: 03 · PR: - · Language: en

## 1. What was wrong

A published page had an owner API but no way for a guest to read it: no route without a session, no way to serve the pictures its snapshot names, and no rule that a guessing script cannot learn which tokens exist. This ticket adds the two guest routes, one 404 for every "no", and a rate limit that refuses only per client address.

- Requirement: [Суть](../issues/03-гостевые-маршруты-backend.md#суть)

## 2. The lookup joins the document and checks Trash a second time

Code: `backend/src/packages/document-publications/document-publication.repository.ts:65-90` · key lines: 85

```ts
  public async findLiveByToken(
    token: string,
    executor: DatabaseExecutor,
  ): Promise<GuestPublicationObject | null> {
    const [row] = await executor
      .select({
        content: documentPublicationModel.content,
        documentId: documentPublicationModel.documentId,
        publishedAt: documentPublicationModel.publishedAt,
        title: documentPublicationModel.title,
        updatedAt: documentPublicationModel.updatedAt,
      })
      .from(documentPublicationModel)
      .innerJoin(
        documentModel,
        eq(documentModel.id, documentPublicationModel.documentId),
      )
      .where(
        and(
          eq(documentPublicationModel.token, token),
          isNull(documentModel.trashedAt),
        ),
      )
      .limit(1);

    return row ?? null;
```

- What it does: Finds a publication by its token only while its document has no `trashed_at`, and selects the snapshot, the title, two dates and the document id; no owner column and no token is read.
- Why here: The ticket's slice 2 asks for `documents.trashed_at is null` as a second guard; why Trash's own delete is not enough on its own is not recorded beyond that ("вторая защита").
- Without it: A publication row that survived a failed Trash transaction would still be served.
- Requirement: [Срез работ, пункт 2](../issues/03-гостевые-маршруты-backend.md#суть)
- Risks and test gaps: The test trashes a document through `POST /documents/trash`, which also deletes the publication, so the join condition alone is not proven by it.

## 3. A picture is served only when four checks agree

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

- What it does: Refuses a picture unless the snapshot names its id (`getDocumentAttachmentIds`), the row belongs to the publication's own document, its `kind` is `image` and its stored type is in the picture list.
- Why here: The ticket's slice 3 lists these conditions (a), (b) and (c); the stored type was found by the bytes at upload (ADR-0022).
- Without it: A guest could read any attachment of the document, a file or an SVG, or another page's picture by guessing ids.
- Requirement: [Срез работ, пункт 3](../issues/03-гостевые-маршруты-backend.md#суть)
- Risks and test gaps: The type is the stored one, not re-read from the file at request time. The tests cover a foreign picture, one not in the snapshot, a text file and an SVG.

## 4. Only the address bucket refuses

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

- What it does: Spends the client address's bucket and throws `RateLimitedError` when it is empty; the process bucket and the token bucket only count, and an empty token bucket writes one fixed warning a window.
- Why here: The ticket and ADR-0029 decision 8 say that only the address bucket refuses, so that forging addresses cannot switch a page off; the warning text carries no token.
- Without it: Either a script could exhaust a token's or the process's bucket and take a published page down, or nobody would be told.
- Requirement: [Суть](../issues/03-гостевые-маршруты-backend.md#суть)
- Risks and test gaps: The address is the client's word unless a trusted proxy sets it (ADR-0024's accepted limit). The warning is per service instance, not shared between processes.

## 5. One 404 body and one header set

Code: `backend/src/packages/document-publications/published-document.controller.ts:41-46` · key lines: 43

```ts
const notFound = (): Response =>
  Response.json(
    { message: DocumentPublicationMessage.PAGE_NOT_FOUND },
    { headers: PAGE_HEADERS, status: HttpCode.NOT_FOUND },
  );

```

- What it does: Builds the single answer used for the switch, the token's shape, an unknown or withdrawn page, Trash, purge, a foreign or non-picture attachment and a missing file.
- Why here: The ticket's slice 5 asks for identical body and headers in every case.
- Without it: Different bodies or headers would tell a guesser which part of a request was right.
- Requirement: [Срез работ, пункт 5](../issues/03-гостевые-маршруты-backend.md#суть)
- Risks and test gaps: Response time can still differ between a token that exists and one that does not; not measured.

## 6. What review found and what remains

> VERIFIED
> Consider: the second defence `trashed_at is null` in `findLiveByToken` (document-publication.repository.ts) has no test of its own — a mutant replacing it with `true` keeps published.test.ts green, because the test reaches Trash only through the API, which deletes the publication in the same transaction; a test should insert a publication for a trashed document directly. Debt for ticket 06.
> Noted: the `kind = image` and byte-detected image type checks of the picture route are each untested alone (the only non-picture fixture, an SVG, fails both); the `documentId` scoping of `findAttachment` is masked by the snapshot check (defence in depth).
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 186526
> Could not verify: timing difference between a live and an unknown token; no seeded comment text was searched for in the answers; no separate-process test.

Code: `backend/src/packages/document-publications/document-publication.repository.ts:82-88` · key lines: 85

```ts
      .where(
        and(
          eq(documentPublicationModel.token, token),
          isNull(documentModel.trashedAt),
        ),
      )
      .limit(1);
```

What remains: the `trashed_at is null` check is held only by Trash deleting the publication in the same transaction; ticket 06 should add a direct test, and the comment-text and timing checks.

## Check yourself

1. Why does an empty token bucket not answer 429, while an empty address bucket does?
   Answer: Anyone can spend a token's bucket from many forged addresses, so refusing on it would let a script switch a published page off; the address bucket is per caller.
   Lines: 210, 223
2. A page is unpublished after a guest saw a picture's `ETag`. What does the guest's revalidation get, and why?
   Answer: A 404, since the 304 branch runs only after the publication, the snapshot and the picture checks passed.
   Lines: 159
3. An attachment of the same document is not named in the snapshot. Is it served?
   Answer: No: the snapshot's attachment ids are checked first, so it is the one 404.
   Lines: 159
