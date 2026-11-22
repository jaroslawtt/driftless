# Critic: debt-cleanup — 2026-11-23

Plan: `.scratch/debt-cleanup/spec.md`
Verdict: Split — ticket 01 carries two independent changes (the backend test cleanup that turns the gate green, and a lock wrapper for the 12 Playwright backends that the gate never runs), and ticket 07 needs the guard that the earlier HANDOFF split made mandatory.

## Objections

### 1. Ticket 07 splits `CLAUDE.md` without a size guard and without changing the rule that made it grow, which ADR-0002 says brings the growth straight back

Fact: `docs/adr/0002-handoff-is-a-snapshot-not-a-log.md:131` (the same cure applied to `HANDOFF.md` in 2026-09) says "Guard включается в том же PR, иначе первый же документный PR после миграции снова начнёт дописывать", and `:115–116` says `CLAUDE.md` "загружается в каждую сессию целиком"; `CLAUDE.md:5732–5733` keeps the rule "Keep this file in sync … update `CLAUDE.md` in the same change", ADRs such as `docs/adr/0009-rich-text-elements.md:243` and `docs/adr/0026-google-sign-in.md:819` tell each ticket to describe its behaviour in `CLAUDE.md`, and the spec's decision 8 (`.scratch/debt-cleanup/spec.md:241–272`) names no line budget for the new root, no check script and no change to that rule.

Judgement: Every epic since ADR-0009 wrote its feature paragraphs into `CLAUDE.md` because the rule and the ADRs say so; after the split the next epic's tickets will append to the short root again, and the 5746-line problem returns within a few epics. The project already solved the same problem once with a budget plus a script (`scripts/check-handoff.mjs`, run by the profile's `docs.handoff.check`); ticket 07 should add the same kind of check for the root `CLAUDE.md` and rewrite the "Keep this file in sync" rule to point at `docs/features/<area>.md`, in the same PR, or the split is a one-off.

Owner decision: accepted 2026-11-23 — ticket 07 adds `scripts/check-claude-md.mjs` (root at most 400 lines, index and `docs/features/*.md` match) to the root `pnpm lint`, which gate fast runs, and rewrites «Keep this file in sync» to send feature descriptions to `docs/features/<area>.md` with one index line in the root (spec, decision 8, commit 3).

### 2. Ticket 01 bundles the gate fix with an e2e lock wrapper that its own acceptance never exercises

Fact: the e2e backend start is `command: "bun run src/index.ts"` at `e2e/attachments/playwright.config.ts:76`, and `CLAUDE.md` says every `pnpm e2e:*` run is "not part of `pnpm test`, the gate or CI"; ticket 01's acceptance in the spec (`.scratch/debt-cleanup/spec.md:330` and `:356–359`) checks only five concurrent `bun test` runs with zero `deadlock detected`, and the "Зачем" section (`:34–40`) gives no observed failure from an e2e start, only that it "может удалить строки".

Judgement: The `deleteTestUsers` helper across 40 test files is what the 23 logged deadlocks point at and what turns the gate green; the new `backend/src/scripts/e2e-backend.ts` plus 12 config edits is a separate change with no reproduced failure and no check inside ticket 01, so a reviewer cannot tell it works. Cut it out of 01: either its own small ticket, or into ticket 03, which already runs `pnpm e2e:web-publishing` and can prove the wrapper starts, releases the locks and forwards `SIGTERM`.

Owner decision: accepted 2026-11-23 — ticket 01 keeps only the backend test cleanup and the lock-wait log, proved by five concurrent runs; the e2e backend lock wrapper moved to ticket 03, whose acceptance runs `pnpm e2e:web-publishing` through it (spec, decision 2).

### 3. `log_lock_waits` can be turned on without recreating the Postgres container that every worktree shares

Fact: in the running container `select name, context from pg_settings where name='log_lock_waits'` answers `log_lock_waits|superuser` (it is off, `source` default), and the `driftless` role is a superuser (`rolsuper = t`); the spec's decision 1 (`.scratch/debt-cleanup/spec.md:146–148`) turns it on through a `command: postgres -c …` line in `docker-compose.yml`.

Judgement: A `command` change takes effect only when the container is recreated, which drops the connections of every worktree's running tests and of the owner's own dev backend, and does nothing on a machine where the container is already up and nobody reruns `docker compose up -d`. `ALTER DATABASE driftless_test SET log_lock_waits = on` (run once by the test preload, which already connects as a superuser to migrate) applies to new test connections with no restart and covers exactly the database the clue is needed for.

Owner decision: accepted 2026-11-23 — the test preload runs `ALTER DATABASE driftless_test SET log_lock_waits = on` (idempotent); `docker-compose.yml` is not changed (spec, decision 1).

## Alternative

Keep the seven-ticket order, with two cuts. Ticket 01 becomes only the backend test cleanup (`deleteTestUsers` in 40 files, `settled()` in the body of `document-sharing.test.ts`, process tests deleting after their backend stops, `log_lock_waits` through `ALTER DATABASE` in the preload), with the five concurrent runs as its proof. The e2e lock wrapper moves into ticket 03 (or a ticket 03b), which runs `pnpm e2e:web-publishing` through it. Ticket 07 adds a line budget for the root `CLAUDE.md` with a check script modelled on `scripts/check-handoff.mjs`, and rewrites the "Keep this file in sync" rule to name `docs/features/<area>.md`. The spec as written is still better than a larger rework such as a separate test database per run: the Postgres log does point at the cleanup order, and the spec rejected the separate database for a sound cost reason.

## What the critic cannot know

The tickets of the epic are not written yet (`.scratch/debt-cleanup/issues/` does not exist), so no `Blocked by:` line could be checked; the order was judged from the table in the spec. There is no product analytics, so how often owners hit the six interface bugs is unknown. The 23 deadlock records were read from the current container log only; older runs and other machines were not seen. Whether the `GET /documents?pageSize=8&pageSize=9` timeout has a lock cause cannot be known until `log_lock_waits` is on, as the spec itself says.
