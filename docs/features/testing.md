# Testing: shared database, locks, e2e rules

> The e2e backend start under advisory locks and the notes on testing the editor in jsdom. The shared database and `bun test` rules are in the root `CLAUDE.md`; each area's own verification paragraph is in its file. Moved out of the root `CLAUDE.md` unchanged; add new text about this area here.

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

In tests, jsdom cannot type into
`contenteditable` or measure a selection: they set the selection and insert
text through editor commands (the instance is on the editable root,
`element.editor`) and stub `Range.getClientRects` and
`document.elementFromPoint`.
