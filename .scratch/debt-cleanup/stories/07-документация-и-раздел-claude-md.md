# Code story — debt-cleanup 07: Документация: устаревшее в `CLAUDE.md` и `HANDOFF.md`, раздел `CLAUDE.md` по областям, проверка размера корня

Kind: pr · Epic: debt-cleanup · Ticket: 07 · PR: - · Language: en

## 1. What was wrong

The root `CLAUDE.md` was 5795 lines that an agent read whole in every session. Rules and feature descriptions were mixed, and several descriptions still promised work that was long done ("no UI yet", "Nothing inserts the nodes yet").

- Requirement: [Суть](../issues/07-документация-и-раздел-claude-md.md#суть)

## 2. The root keeps rules and an index, the rest moved verbatim

Code: `CLAUDE.md:256-260` · key lines: 256, 258

```md
- Keep the docs in sync in the same change. A feature's description is written in
  `docs/features/<area>.md`; a new area gets a new file and one row in the index
  table above. The root `CLAUDE.md` holds only the stack, commands and
  conventions, and `pnpm lint` fails when it passes 400 lines
  (`scripts/check-claude-md.mjs`).
```

- What it does: Replaces the "keep this file in sync" rule. Feature text goes to `docs/features/<area>.md`; the root gets one index row per new area.
- Why here: The ticket names the working agreements of `CLAUDE.md` as the place to change. The move itself was a script run once and not committed; a multiset comparison of non-empty lines before and after (in the ticket's Результат) showed 0 lost and 0 doubled lines.
- Without it: New feature text would go back into the root and grow it again.
- Requirement: [Срез работ, item 3](../issues/07-документация-и-раздел-claude-md.md#срез-работ)
- Risks and test gaps: Cross-references written as "below" or "above" in moved text now sometimes point into another file; the section names are kept so a search finds them. The monorepo paragraph was cut at line boundaries, so its first sentence is split between the root and `documents.md`.

## 3. A check that fails `pnpm lint` on a grown root

Code: `scripts/check-claude-md.mjs:37-41` · key lines: 38

```js
const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
if (lines.length > MAX_LINES) {
  problems.push(
    `CLAUDE.md: ${lines.length} строк при пределе ${MAX_LINES}. Описание возможности пишется в ${FEATURES}/<область>.md, в корень идут только стек, команды и договорённости`,
  );
```

- What it does: Fails when the root passes 400 lines, when a `docs/features/*.md` file is not named in the root, or when the index names a missing file. It runs first in the root `lint` script, which the gate runs.
- Why here: The ticket names `scripts/check-handoff.mjs` as the model and `package.json:7` as the place to run it; the 400-line limit is the ticket's.
- Without it: Nothing stops the root from growing back to thousands of lines.
- Requirement: [Срез работ, item 3](../issues/07-документация-и-раздел-claude-md.md#срез-работ)
- Risks and test gaps: The three failing cases were run by hand on temporary copies (output in the ticket's Результат); there is no committed test for the script, as for `check-handoff.mjs`.

## 4. What was deliberately not changed

Product description and name, old ADRs that tell to describe things in `CLAUDE.md`, and per-directory `CLAUDE.md` files are outside the ticket.

## 5. How it was checked

`node scripts/check-claude-md.mjs` exit 0, three red runs on broken copies, `node scripts/check-handoff.mjs` exit 0, `gate fast` green.

## 6. What review found and what remains

> VERIFIED
> Consider: the root's monorepo paragraph was cut on a line boundary ("the backend serves the `auth`" then "`shared`"), a broken sentence.
> Noted: line multiset of the old CLAUDE.md against the root plus `docs/features/*.md`: 21 lines lost, all deliberate fixes of the first commit; 79 added, 51 of them index and title lines, the rest rewritten phrases and the offline "Limit" sentence; 16 files and 16 index rows; `check-claude-md.mjs` exit 0 on the tree, exit 1 on an orphan file and on a 471-line root; it runs first in the root `lint`; six "above"/"below" references now point into another file.
> Dismissed: the index and title lines in the line count are expected.
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: unknown

The orchestrator acted on both in c2ae51d: the root's sentence now names the three packages and points at the index, and four section references name the file they live in (`styling.md:58`, "above «Make available offline»", is a menu position, not a reference). Gate fast on c2ae51d green (exit 0, [gate] green (fast)).

What remains: two ADRs (0009, 0026) still tell people to describe things in `CLAUDE.md`; the root's agreement overrides them.

## Check yourself

1. Why does the check compare the index with the files in both directions?
   - Answer: A file missing from the index would never be read by an agent, and an index row without a file sends the agent to nothing.
   - Lines: `scripts/check-claude-md.mjs:37-41`
2. Where does a new feature's description go now?
   - Answer: Into `docs/features/<area>.md` in the same PR; the root only gets an index row for a new area.
   - Lines: `CLAUDE.md:256-260`
