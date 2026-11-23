# Code story — debt-cleanup 03: E2E-backend под замками чистильщиков и браузерные пробелы публикации и возврата сети

Kind: pr · Epic: debt-cleanup · Ticket: 03 · PR: - · Language: en

## 1. What was wrong

Every `pnpm e2e:*` run starts its own backend on the shared `driftless_test`, and a starting backend at once runs the
retention purges and the attachment sweeper over every row of that database. Tests of those cleaners, in other
worktrees, seed such rows under session-level advisory locks 5005004, 5005003 and 5005002; the process tests take the
same locks before they start a backend, the e2e runs did not. Separately, three behaviours of the web-publishing
epic ("Saving…" in the Share dialog, the "Too many requests" page, the 304 of the picture bridge) were held only by
unit tests, and the wait for the local copy before the reload on return of the network was held by none: replacing
its condition with `() => true` left all 11 tests of `offline-document.test.tsx` green.

- Requirement: [Суть](../issues/03-e2e-backend-под-замками-и-пробелы-проверок.md#суть)

## 2. One wrapper starts the backend of all 12 e2e configs

Code: `backend/src/scripts/e2e-backend.ts:61-72` · key lines: 63, 64, 67

```ts
isLockHeld = true;

for (const key of START_LOCK_KEYS) {
  await lockConnection`SELECT pg_advisory_lock(${key})`;
}

const child = Bun.spawn(["bun", "run", "src/index.ts"], {
  env: process.env,
  stderr: "inherit",
  stdin: "ignore",
  stdout: "inherit",
});
```

- What it does: holds the three advisory locks on a connection of its own, in the process tests' order, and only
  then starts `bun run src/index.ts` with the environment Playwright gave it; the code below the fragment polls
  `/auth/me` (a 401 counts as an answer), lets the locks go after the first answer, forwards `SIGTERM` and `SIGINT`
  to the backend and exits with its code. All 12 `e2e/*/playwright.config.ts` now use it as the `webServer`
  command, and their backend `timeout` is 150 s because the wait for the locks counts in it.
- Why here: the ticket names the script and its steps (item 1) and the 12 configs (item 2); why the order is
  5005004, 5005003, 5005002 is the process tests' order, recorded in `account-process.test.ts`.
- Without it: an e2e backend that starts while another worktree's cleaner test has seeded rows under those locks can
  sweep them.
- Requirement: [Срез работ, items 1-2](../issues/03-e2e-backend-под-замками-и-пробелы-проверок.md#срез-работ)
- Risks and test gaps: the wrapper has no test of its own. It was checked by a run: with Postgres sampled while it
  started, the locks 5005002, 5005003 and 5005004 were held before the first answer and gone after it. The locks are
  let go at the first answer, not when the backend's boot purge ends, as in the process tests.

## 3. The web-publishing e2e holds one server action to see "Saving…"

Code: `e2e/web-publishing/web-publishing.e2e.ts:354-380` · key lines: 361, 366, 367, 380

```ts
  let isActionHeld = false;
  let releaseAction: () => void = () => {};
  const actionReleased = new Promise<void>((resolve) => {
    releaseAction = resolve;
  });
  const documentPath = `/documents/${documentId}`;

  await ownerPage.route(
    (url) => url.pathname === documentPath,
    async (route) => {
      if (
        !isActionHeld &&
        route.request().method() === "POST" &&
        route.request().headers()["next-action"] !== undefined
      ) {
        isActionHeld = true;
        await actionReleased;
      }

      await route.continue();
    },
  );
  await dialog
    .getByRole("button", { name: "Update published version" })
    .click();
  await expect.poll(() => isActionHeld).toBe(true);
  await expect(dialog.locator("[aria-live='polite']")).toHaveText("Saving…");
```

- What it does: `page.route` on the document's own URL holds the first POST that carries a `Next-Action` header
  (a server action) until the test releases it; while it is held the test reads the notice "Saving…" and sees
  `aria-disabled="true"` on the "Publish to web" switch and "Copy public link". The same test now also checks the 304
  of the picture bridge on the guest's reload and, with one `X-Forwarded-For` address of the documentation range, the
  page "Too many requests. Try again in a minute." with status 200 after a burst of 100 requests.
- Why here: the ticket's item 3 lists the three steps and names this file; the choice of the "Update published
  version" click as the held action (the switch and "Copy link" both exist then) is mine, not recorded.
- Without it: only unit tests hold these three behaviours; a change in the Next bridge or in the dialog's wiring
  would not fail any browser run.
- Requirement: [Срез работ, item 3](../issues/03-e2e-backend-под-замками-и-пробелы-проверок.md#срез-работ)
- Risks and test gaps: the burst is 100 requests, not the ticket's 60, since the limiter refills one request a
  second and 60 sent one after another could all pass; the 304 depends on the browser revalidating a `no-cache`
  picture on reload, which passed in the one run in Chromium.

## 4. The offline test holds the local copy's write and expects no reload

Code: `frontend/src/_pages/offline-document/offline-document.test.tsx:349-373` · key lines: 354, 360, 364

```ts
    it("waits for the local copy to be written before it reloads", async () => {
      const editor = await ready();
      let release: () => void = () => {};

      gate.wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      editor.commands.insertContentAt(editor.state.doc.content.size, {
        type: "paragraph",
        content: [{ type: "text", text: "Typed offline" }],
      });
      goOnline();
      await new Promise((resolve) => setTimeout(resolve, 300));

      // The write is still out: a reload now would lose the edit.
      expect(reloadPage).not.toHaveBeenCalled();

      release();

      await waitFor(
        () => {
          expect(reloadPage).toHaveBeenCalledTimes(1);
        },
        { timeout: 4000 },
      );
```

- What it does: `gate.wait` makes the store's `createLocalCopy` and `appendLocalUpdates` wait for the test; the page
  edits offline, `online` arrives, and the test requires that `reloadPage` is not called while the write is out, then
  called once after the test lets it go.
- Why here: the ticket's item 4 names this file and the test; the mock of the store module as the way to delay a
  write is mine.
- Without it: the condition passed to `waitUntilWritten` in `document-save-provider.tsx` could become `() => true`
  and no test would fail.
- Requirement: [Срез работ, item 4](../issues/03-e2e-backend-под-замками-и-пробелы-проверок.md#срез-работ)
- Risks and test gaps: checked by the temporary edit the ticket asks for: with `() => true` the new test fails
  (`expected "vi.fn()" to not be called at all, but actually been called 1 times`) and the other 11 stay green.

## 5. What was deliberately not changed

No production code. The three other e2e files that expect 204 from `POST /documents/trash` (`comments`,
`full-text-search`, `attachments`) are not touched: the endpoint answers 200 since web-publishing/02, so the
`pnpm e2e:comments` run fails at that assertion for a reason this ticket did not cause.

## 6. How it was checked

`pnpm lint`, `pnpm typecheck` and `pnpm test` exit 0; `pnpm e2e:web-publishing` and `pnpm e2e:spaces` exit 0 on ports
3200/3201 (3100/3101 were taken by another session); the offline test file is green and red under the `() => true`
edit. Numbers are in the ticket's «Результат».

## 7. What review found and what remains

> VERIFIED
> Act on: [low, fixed in 682d8852] a new comment in `offline-document.test.tsx` was in Russian, not the team's English; [fixed in 9f7185e5] the comments, attachments and full-text-search e2e runs still expected 204 from `POST /documents/trash`, which answers 200 `{ unpublishedIds }` since web-publishing/02 — `pnpm e2e:comments` is green again (1 passed, exit 0).
> Consider: [low] `e2e-backend.ts:55-66` — a SIGKILL from Playwright can leave the child backend running (SIGTERM is forwarded, and no lock is held after startup); [low] `e2e-backend.ts:36-44,70-76` — readiness accepts any answer on `PORT`, so with a foreign process on the port the locks go early and our backend fails with EADDRINUSE.
> Noted: lock order 5005004, 5005003, 5005002 matches the process tests; every failure path releases the locks; the 429 step sends 100 requests because the limiter refills one a second.
> Dismissed: none
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 207045
> Could not verify: the reviewer ran no e2e; the 429 and 304 steps passed once; nine of the twelve configs were edited and not run.

What remains: the two low wrapper risks above; the other nine e2e runs go through the wrapper only on their next run.

## Check yourself

1. Why does the wrapper take the locks before it starts the backend, and not after the first answer?
   Answer: the backend's purges and the sweeper run at once at its start, so the locks must already be held then;
   they are let go at the first answer. Lines: 63, 64, 67.
2. Why does the e2e hold the first server-action POST instead of every request to the page?
   Answer: other requests to the same URL (page loads) must pass; only a request with a `Next-Action` header is the
   publication change, and only the first is held. Lines: 361, 366, 367.
3. Why does the offline test assert that `reloadPage` was not called before it releases the write?
   Answer: the reload on return of the network must wait until the local copy is written, or the edit is lost; the
   assertion fails when the wait is replaced by `() => true`. Lines: 360, 364.
