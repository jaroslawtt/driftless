# Code story — web-publishing 02: Backend владельца: таблица публикаций, снимок, `trash` с `unpublishedIds`, выключатель

Kind: pr · Epic: web-publishing · Ticket: 02 · PR: - · Language: en

## 1. What was wrong

The owner had no way to publish a document, refresh its snapshot or unpublish it, and moving documents to Trash told the frontend nothing about publications. This ticket adds the table, the owner routes behind a switch that stays off, and makes Trash delete publications and report which ones.

- Requirement: [Суть](../issues/02-публикация-владельца-на-backend.md#суть)

## 2. The trash and the publication delete share one transaction

Code: `backend/src/packages/documents/document.service.ts:712-720` · key lines: 717, 718, 719

```ts
      await this.documentRepository.updateLifecycle(
        { action, ids, ownerId: userId },
        executor,
      );

      return action === "trash"
        ? await this.documentRepository.deletePublications(ids, executor)
        : [];
    });
```

- What it does: After the lifecycle UPDATE, a move to Trash deletes the publications of the same ids and returns the ids that had one; every other action returns `[]`.
- Why here: The ticket names `DocumentService.trash` in the files and requires the delete in the same transaction as `updateLifecycle`; ADR-0029 decision 9 says Trash unpublishes for good. The transaction already holds the documents `FOR UPDATE` (`lockOwned`).
- Without it: A publication of a document in Trash could survive a crash or a race between the two statements, and the frontend could not tell which publications went.
- Requirement: [Срез работ, пункт 5](../issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: `trash()` in the same service still answers the room listener and the 200 body outside this transaction; a failure of that listener is logged and never changes the answer. Restore deliberately brings nothing back.

## 3. A publish holds the document FOR KEY SHARE, Trash holds FOR UPDATE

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

- What it does: Reads the document with the caller's standing and, when `lock` is set, `FOR KEY SHARE`; null for a missing document or one the caller neither owns nor is a member of.
- Why here: The ticket (item 4) prescribes `FOR KEY SHARE` for `PUT` so the room's ordinary write is not blocked, while the move to Trash takes `FOR UPDATE`. Why `KEY SHARE` rather than `SHARE` is the ticket's decision; the reason is not recorded beyond that.
- Without it: Without the lock, a publish and a trash could interleave and leave a publication on a document in Trash.
- Requirement: [Срез работ, пункт 4](../issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: The test of both orders simulates the trash transaction by hand (`SELECT … FOR UPDATE`, then UPDATE); it does not run `DocumentService.trash` while a real publish waits. A plain UPDATE of `trashed_at` would not conflict with `KEY SHARE`, which is why the real trash selects `FOR UPDATE` first.

## 4. The snapshot read, the limiter and the upsert run under that lock

Code: `backend/src/packages/document-publications/document-publication.service.ts:125-148` · key lines: 126, 128, 130

```ts
    return await this.database.transaction(async (executor) => {
      const document = await this.readOwned(owned, executor, { lock: true });

      this.spend(owned.userId);

      const content = this.currentContent(owned.documentId, document);
      const contentHash = hashOf(content);
      const { created, publication } =
        await this.documentPublicationRepository.upsert(
          {
            content,
            contentHash,
            documentId: owned.documentId,
            title: getDocumentTitle({
              content,
              fallback: DEFAULT_DOCUMENT_TITLE,
            }),
            token: this.token.generate(),
          },
          executor,
        );

      return { created, publication: toDto(publication, true) };
    });
```

- What it does: Reads and locks the document (404/403 checks inside `readOwned`), spends the user's write token, builds the snapshot from the live room or the stored content, and upserts keeping an existing token.
- Why here: The ticket lists `findLive`, the order of refusals (access, then 429) and token persistence; the order inside one transaction is its design.
- Without it: Taking the token before the checks would charge a stranger's refused call to the bucket; reading the content before the lock could snapshot a document that went to Trash meanwhile.
- Requirement: [Срез работ, пункты 3 и 4](../issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: The limiter is in process memory, one per process, as the project's other limiters; a refused PUT after the token is spent still costs a token when the upsert later fails.

## 5. The sweeper counts the snapshot as a reference

Code: `backend/src/packages/document-attachments/document-attachment.repository.ts:264-273` · key lines: 271, 272

```ts
      // The published snapshot, which a visitor reads (ADR-0029, decision 4),
      // is a reference like a version's content.
      const [publication] = await executor
        .select({ content: documentPublicationModel.content })
        .from(documentPublicationModel)
        .where(eq(documentPublicationModel.documentId, documentId));

      for (const id of getDocumentAttachmentIds(publication?.content)) {
        referenced.add(id);
      }
```

- What it does: Adds the images named by the publication's `content` to the set of referenced attachment ids, next to the current content and every stored version.
- Why here: The ticket lists the file (reference query) and item 8; ADR-0029 decision 4 says a visitor reads the images of the snapshot.
- Without it: An image only the snapshot names, older than 7 days, would be deleted and the public page would show a broken picture.
- Requirement: [Срез работ, пункт 8](../issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: The test inserts the publication row directly; the sweeper does not know the publication is later deleted, so an unpublished document's image is swept on the next run after seven days, as designed.

## 6. With the switch off the routes answer 404 before the session

Code: `backend/src/packages/document-publications/document-publication.controller.ts:72-85` · key lines: 72, 80, 81, 82

```ts
    if (!isEnabled) {
      const notFound = (): never => {
        throw new HttpError({
          message: DocumentPublicationMessage.NOT_FOUND,
          status: HttpCode.NOT_FOUND,
        });
      };

      this.routes.get(path, notFound);
      this.routes.put(path, notFound);
      this.routes.delete(path, notFound);

      return;
    }
```

- What it does: When `isEnabled` is false only 404 handlers are registered for the three routes and the session plugin is never attached.
- Why here: The ticket names `account.controller.ts` (the Google routes) as the model for a 404 before the session; the same pattern is used for `GET /account/publications`.
- Without it: With the plugin attached, a switched-off feature would answer 401 to a signed-out request and so reveal that the route exists.
- Requirement: [Срез работ, пункт 9](../issues/02-публикация-владельца-на-backend.md#суть)
- Risks and test gaps: `config.webPublishing.enabled` is true in every backend test (the preload pins it); the off case builds its own controllers, so the real wiring of `document-publications.ts` with the switch off is not run.

## 7. What was deliberately not changed

Guest routes, the public page, the dialog, toasts and `/settings` (tickets 03-05) are untouched; the frontend only reads the new Trash body. Archive, unarchive, restore and purge still answer 204 and restore does not bring a publication back.

## 8. How it was checked

- `pnpm --filter @driftless/backend test` exit 0 (1084 tests, 0 fail), `pnpm exec vitest run frontend/src/packages/documents/libs/actions/document-actions.test.ts` exit 0.
- `gate fast` exit 0: lint, typecheck and test green.
- The sweeper test fails when the snapshot accounting is removed (checked by hand, then restored).

## 9. What review found and what remains

> VERIFIED
> Noted: low — backend/src/packages/document-publications/document-publications.test.ts:597-640 the "trash first" race order holds the row lock with a hand-written transaction (SELECT … FOR UPDATE, then UPDATE trashed_at), not DocumentService.trash; the publish-first order goes through the real trash route, so the item holds, but a regression where the real trash stops taking FOR UPDATE is caught only indirectly; low — document-publication.service.ts publish spends the 429 token inside the transaction after the row lock, so a PUT whose upsert later fails still costs a token (minor).
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 188224
> Could not verify: the exact 1084-pass count (gate full suite green, count not re-read); that no log line holds the token beyond the console spies existing (document-publications.test.ts:884) and the service writing no logs; migration 0024 not diffed against db:generate beyond the green typecheck and test run; the 429 test, the frontend documentsTrashAction change and the canonical-JSON move not re-read, only backed by the green gate.

Code: `backend/src/packages/document-publications/document-publications.test.ts:597-640` · key lines: 615, 620

```ts
        }
      ).unpublishedIds,
    ).toEqual([documentId]);
    expect(await rowCount(documentId)).toBe(0);
  });

  test("trash first: a publish that waits for the row finds the Trash and is 404", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    let release = (): void => {};
    let locked = (): void => {};
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    // What a move to Trash holds: the row FOR UPDATE, trashed_at set.
    const trashing = database.transaction(async (executor) => {
      await executor
        .select({ id: documentModel.id })
        .from(documentModel)
        .where(eq(documentModel.id, documentId))
        .for("update");
      await executor
        .update(documentModel)
        .set({ trashedAt: new Date() })
        .where(eq(documentModel.id, documentId));
      locked();
      await released;
    });

    await isLocked;

    let answer: Response | null = null;
    const publishing = put(owner, documentId).then((response) => {
      answer = response;
    });

    await Bun.sleep(200);
    expect(answer).toBeNull();
    release();
    await trashing;
    await publishing;
```

What remains: the "trash first" race order simulates the move to Trash by hand, so a regression where `DocumentService.trash` stops locking the row `FOR UPDATE` is caught only through the publish-first order; a PUT whose upsert fails after the limiter still spends a token.

## Check yourself

1. Why does the publish read the document `FOR KEY SHARE` and not `FOR UPDATE`, and what stops a publication from surviving a move to Trash?
   - Answer: `KEY SHARE` does not block the room's ordinary writes but conflicts with the `FOR UPDATE` of the trash, so the two serialize: publish first means trash then deletes the row, trash first means the publish finds `trashed_at` and answers 404.
   - Lines: `backend/src/packages/document-publications/document-publication.repository.ts:48-50`
2. Why does the limiter token get spent after the access checks?
   - Answer: the ticket's order of refusals puts 429 last, so a stranger's or a member's refused call costs nothing.
   - Lines: `backend/src/packages/document-publications/document-publication.service.ts:126-128`
