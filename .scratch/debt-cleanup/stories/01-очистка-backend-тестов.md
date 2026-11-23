# Code story — debt-cleanup 01: Очистка backend-тестов без взаимоблокировок на общей driftless_test

Kind: pr · Epic: debt-cleanup · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

Backend tests of every worktree share one database, `driftless_test`. Its Postgres log held 23 `deadlock detected`
entries; in 21 of them a test's `afterEach` cleanup (`delete from users`) met a notification write the test had
started itself and never waited for, because the request that triggers it does not await it. The tests also had no
way to show who a slow query waited for. This change makes one cleanup helper, moves every user-deleting test to it,
and turns on lock-wait logging in the test database.

- Requirement: [Суть](../issues/01-очистка-backend-тестов.md#суть)

## 2. One helper deletes test users: wait first, then repeat on deadlock

Code: `backend/src/libs/test-helpers/delete-test-users/delete-test-users.helper.ts:28-47` · key lines: 30, 41, 42

```ts
  const settled = options.settled ?? (() => notificationProducer.settled());

  await settled();

  for (let attempt = 1; ; attempt++) {
    try {
      await database.client
        .delete(userModel)
        .where(inArray(userModel.id, [...ids]));

      return;
    } catch (error) {
      if (
        toSafeLogEntry(error).code !== DEADLOCK_CODE ||
        attempt >= MAX_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
```

- What it does: waits for the background notification writes, then runs the delete; if Postgres cancels it with
  SQLSTATE `40P01` it runs it again, four tries in all, and any other error is thrown at once.
- Why here: the ticket names the helper and its two behaviours (wait for `settled()`, repeat on `40P01` up to three
  times); why the delete cannot simply be made lock-free is not recorded.
- Without it: each of the 40 test files would keep its own bare delete, racing the notification writes it started.
- Requirement: [Срез работ, item 1](../issues/01-очистка-backend-тестов.md#срез-работ)
- Risks and test gaps: the helper imports the `notifications` barrel, which wires the notification listeners onto the
  shared service singletons; the full backend run passed, but a test that used those singletons unwired before now
  writes notifications. The deadlock itself is simulated (a mocked `delete` throwing a `40P01` error), not produced
  by two real sessions.

## 3. A test that deletes rows itself waits for the same writes

Code: `backend/src/packages/document-sharing/document-sharing.test.ts:258-262` · key lines: 260

```ts
    // The join by link wrote an access notification in the background; the
    // delete below must not meet that write.
    await notificationProducer.settled();
    await database.client
      .delete(documentModel)
```

- What it does: the "deleting a document deletes its share link and members" test waits for the access
  notification the link join started before it deletes the document.
- Why here: the ticket names this test among the bodies that must wait (item 3); the second test of the block
  deletes through the helper, which waits itself.
- Without it: the document delete can meet the join's notification write.
- Requirement: [Срез работ, item 3](../issues/01-очистка-backend-тестов.md#срез-работ)
- Risks and test gaps: other tests that delete non-user rows after notifying requests are not covered; the ticket
  names only this one.

## 4. The preload turns lock-wait logging on

Code: `backend/bun-test.setup.ts:87-91` · key lines: 87, 89, 90

```ts
  const quotedName = `"${databaseName.replace(/"/g, "$&$&")}"`;

  await lockConnection.unsafe(
    `ALTER DATABASE ${quotedName} SET log_lock_waits = on`,
  );
```

- What it does: before the migration, under the same advisory lock, sets `log_lock_waits = on` on the test
  database named in `TEST_DATABASE_URL`, quoting the name as an identifier.
- Why here: the ticket (item 5) puts it in the preload before the migration; running it under the migration lock
  so two starting runs do not update the database row at once is my addition, not recorded elsewhere.
- Without it: a repeat of the `GET /documents` timeout would leave no line in the Postgres log saying whom it waited
  for.
- Requirement: [Срез работ, item 5](../issues/01-очистка-backend-тестов.md#срез-работ)
- Risks and test gaps: only new sessions see the setting; `docker-compose.yml` is untouched, as the ticket requires.

## 5. What was deliberately not changed

No production code, no change to the registry timing test (ticket 02), no e2e wrapper (ticket 03), no retry for account deletion in production (ticket 05). Process
tests whose backend lives for the whole file still delete in `afterEach`; they use the helper, whose retry covers the
race, because their backend's notification writes run in another process and `settled()` cannot see them.

## 6. How it was checked

`pnpm lint`, `pnpm typecheck` and `pnpm test` exit 0 (1110 backend tests pass), the helper's own test file, and the
document-sharing file ten times in a row. Five rounds of two concurrent full runs from two worktrees: all ten exit 0
with 1110 pass, and the Postgres log has zero `deadlock detected` lines (23 before). The first attempt had failed on
global row counts and 5 s lock-wait hook timeouts in the tests; the same change fixes both (the google-sign-in test
counts only its own rows, the six process tests wait up to 120 s for a peer's lock). Numbers are in the ticket's
«Результат».

## 7. What review found and what remains

> VERIFIED
> Act on: none
> Consider: [low] the notifications process test may still start backends inside `test()` bodies under the default 5 s timeout; only the `beforeAll` hooks got `LOCK_WAIT_TIMEOUT_MS`. Not seen failing in the ten concurrent runs.
> Noted: the 40P01 retry is tested with a mocked error; the helper imports the notifications barrel, and the full run (1110 pass) shows no test relied on its listeners being unwired.
> Dismissed: none
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 199495
> Could not verify: the "23 deadlock lines before" figure (the Postgres container log had rotated); the reviewer's gate run came from the cache.

What remains: the frontend test «drops a late answer once the selection changed» in `document-version-history.test.tsx` failed once in a full gate run and passed alone; it went to ticket 02.

## Check yourself

1. Why does the helper wait for `settled()` before the first delete, and why is that not enough for a process test?
   Answer: the delete must not meet a notification write started by the same test; a separate backend process has
   its own producer, so only the retry on `40P01` covers it. Lines: 30, 41-42.
2. What stops the retry from hiding real failures?
   Answer: only SQLSTATE `40P01` is repeated, at most four tries; every other error is thrown immediately.
   Lines: 41, 42.
3. Why is the database name quoted instead of bound as a parameter in `ALTER DATABASE`?
   Answer: a name there is an identifier, and Postgres does not accept bind parameters for identifiers. Lines: 87-90.
