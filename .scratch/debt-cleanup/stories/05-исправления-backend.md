# Code story — debt-cleanup 05: Backend: частота комментариев, очистка Корзины, уведомления при восстановлении, встраивание картинок, удаление аккаунта

Kind: pr · Epic: debt-cleanup · Ticket: 05 · PR: - · Language: en

## 1. What was wrong

Five small backend faults with no new routes or migrations: comment writes spent the rate-limit token before the access and repeat checks; the hourly Trash purge left retained room state of purged documents in memory; a COMMENTS notice was lost while a restore held the room; the published picture's CSP had no `frame-ancestors`, which ADR-0029 decision 12 promised; and account deletion could answer 500 when Postgres cancelled it as a deadlock victim against a notification write.

- Requirement: [Суть](../issues/05-исправления-backend.md#суть)

## 2. The write token is peeked first and spent after the access and repeat checks

Code: `backend/src/packages/document-comments/document-comment.service.ts:745-751` · key lines: 745, 748

```ts
  private peekWriteToken(userId: string): void {
    const entry = this.buckets.get(userId);

    if (entry !== undefined && !entry.bucket.peek(1)) {
      throw new DocumentCommentError("rate-limited", RETRY_AFTER_SECONDS);
    }
  }
```

- What it does: `peekWriteToken` only looks at the user's bucket: an empty one is a 429 before any database work. The five writes (new thread, reply, edit, delete, resolve/reopen) call `takeWriteToken` inside their transaction, after the access check and after the lookup of a repeated `requestId` (a resolve into the state already reached also spends nothing).
- Why here: The ticket names `takeWriteToken` before `withAccess` in `document-comment.service.ts` as the place to change.
- Without it: A 404 or a repeat of the same request used up the 30-a-minute limit, so 31 refused or repeated calls blocked the user's next real write.
- Requirement: [Срез работ, item 1](../issues/05-исправления-backend.md#срез-работ)
- Risks and test gaps: A thread, reply or edit that later fails a limit check (409) has already spent its token; the ticket does not say whether it should not. The existing 30-write test needed a change (it resolved an already resolved thread 30 times, which is now free): it alternates resolve and reopen.

## 3. The hourly Trash purge tells the room registry which documents it deleted

Code: `backend/src/packages/documents/libs/packages/trash-purger/trash-purger.package.ts:129-138` · key lines: 129, 131

```ts
      if (ids.length > 0 && this.lifecycleListener !== null) {
        try {
          await this.lifecycleListener.onDocumentsPurged(ids);
        } catch (error: unknown) {
          console.error(
            "Telling the rooms about purged documents failed",
            toSafeLogEntry(error),
          );
        }
      }
```

- What it does: After each batch, the ids that `deleteTrashedBefore` now returns (it returned a count) go to `onDocumentsPurged`; a listener that throws is logged with `toSafeLogEntry` and the run goes on. The `collaboration` barrel hands the registry to the purger beside `documentService.setLifecycleListener`.
- Why here: The ticket names `purgeExpired` and the barrel `collaboration.ts` among its files; why the purger was left out earlier is not recorded.
- Without it: A closed room's retained unsaved state and history timer of a purged document stayed in memory; only the owner's purge cleared them.
- Requirement: [Срез работ, item 2](../issues/05-исправления-backend.md#срез-работ)
- Risks and test gaps: The new test runs under the purger tests' lock 5005002 with a fake listener; the real registry is not connected in it (the registry's own `onDocumentsPurged` was tested before).

## 4. A COMMENTS notice that comes while a restore holds the room is sent after the release

Code: `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts:361-367` · key lines: 363, 364

```ts
    if (entry.isFrozen) {
      // Re-inserted, so the map keeps the order of the latest arrivals.
      entry.heldNotices.delete(change.threadId);
      entry.heldNotices.set(change.threadId, change);

      return;
    }
```

- What it does: While `entry.isFrozen`, the last notice per thread is kept in `heldNotices` (a re-insert keeps arrival order). `release` sends them after the restore did not replace the document; `detach` and the close after a failed commit clear them.
- Why here: The ticket names `onCommentThreadChanged` and its `isFrozen` condition; the registry's old comment says the clients read the list again at their next sync.
- Without it: A notice for a thread changed during a restore that replaced nothing was lost, and open clients showed stale threads until a reconnect.
- Requirement: [Срез работ, item 3](../issues/05-исправления-backend.md#срез-работ)
- Risks and test gaps: Only the last notice per thread survives; the earlier versions are not sent. Clients apply by version, so that is enough.

## 5. withDeadlockRetry repeats the account deletion's transaction on SQLSTATE 40P01

Code: `backend/src/libs/helpers/with-deadlock-retry/with-deadlock-retry.helper.ts:20-33` · key lines: 25, 28

```ts
const withDeadlockRetry = async <T>(
  work: () => Promise<T>,
  { attempts = DEFAULT_ATTEMPTS }: { attempts?: number } = {},
): Promise<T> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error: unknown) {
      if (!isDeadlock(error) || attempt >= attempts) {
        throw error;
      }
    }
  }
};
```

- What it does: Runs `work` up to `attempts` times (default 3); only an error with code `40P01` (on the error or on its `cause`, where Drizzle puts the driver's error) is repeated, anything else and the last deadlock are thrown. `AccountService.deleteAccount` wraps its transaction in it.
- Why here: The owner's decision in the critic file and the ticket: a lock-order fix was rejected because the notification insert checks three foreign keys to the user in an order Postgres picks.
- Without it: A notification write to the user, running at the same moment, could make Postgres cancel the deletion, which answered 500.
- Requirement: [Срез работ, item 5](../issues/05-исправления-backend.md#срез-работ)
- Risks and test gaps: The test is deterministic: a second connection holds a notification insert (key share on the later document) and then asks for the earlier one, which the deletion has locked. With the retry replaced by a plain rethrow it fails with 500 (output in the ticket's Результат).

## 6. The guest picture's CSP carries frame-ancestors

Code: `backend/src/packages/document-publications/published-document.controller.ts:34-35` · key lines: 35

```ts
  "Content-Security-Policy":
    "default-src 'none'; sandbox; frame-ancestors 'none'",
```

- What it does: the guest picture answers the longer CSP; the Next bridge passes the header unchanged and `next.config.ts` is untouched. ADR-0029 gets a dated «Уточнение» to decision 12 and `CLAUDE.md` the new value.
- Why here: the ticket names `published-document.controller.ts:34`; the ADR text recorded why `next.config.ts` sets no CSP on `/api/published/*`.
- Without it: only `X-Frame-Options: DENY` kept the picture out of a foreign frame.
- Requirement: [Срез работ, item 4](../issues/05-исправления-backend.md#срез-работ)
- Risks and test gaps: `pnpm e2e:web-publishing` (the picture still loads on `/p/<token>`) is in the ticket's check list; see the ticket's Результат for whether it ran.

## 7. What was deliberately not changed

`frame-ancestors` for member attachments and avatars, `40P01` retries in other transactions, and `generation` in `GET /documents/:id` are out of the ticket.

## 8. What review found and what remains

> VERIFIED
> Consider: none
> Noted: [low] deleteComment spends the write token before its 403 checks (document-comment.service.ts:482), unlike edit; [low] a 409 limit or thread-resolved refusal after the repeat check also spends a token (document-comment.service.ts:246, :348) — the ticket names only 404 and repeats as free; [low] frontend/next.config.ts:30-33 comment still credits only X-Frame-Options for the picture
> Dismissed: none
> Gate: orchestrator's gate fast on 88ce460 green (exit 0, [gate] green (fast)); two earlier runs were cut by machine load, not by the code
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 203753
> Could not verify: the documents.test.ts purger case and the deadlock-test mutation were not rerun by the verifier (the implementer's mutation output is in the ticket); e2e:web-publishing not run (port 3100 held by an older server)

What remains: the three low notes above (the delete path spends its token before the 403 checks, a 409 refusal after the repeat check spends a token, the stale comment in `frontend/next.config.ts:30-33`); `pnpm e2e:web-publishing` was not run in this ticket.
