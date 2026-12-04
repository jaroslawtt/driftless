# Critic: version-history-view — 2026-12-04

Plan: `.scratch/version-history-view/spec.md`
Verdict: Reorder — the layout and the five results are right, but ticket 02 hangs on a ticket 01 whose history half it deletes, and the e2e suites that 02–04 break stay broken until ticket 05.

## Objections

### 1. Decision 1 builds a hand-made modal layer where the Radix Dialog the panel already uses gives the same layer

Fact: `frontend/src/libs/components/ui/sheet.tsx:5` builds `Sheet` on `Dialog as SheetPrimitive` from `radix-ui`, and `SheetContent` renders inside `SheetPortal` (`:59`, `:85`). The history `Sheet` is mounted from the top bar (`editor-top-bar.tsx:143`), and the editor stays mounted under it today. Yet the spec's ticket 02 says "`Sheet` истории удалён", decision 1 describes a `fixed inset-0` component with hand-set `role="dialog"`, `aria-modal` and `inert`, and option A lists "новый слой поверх страницы (фокус, `Escape`, порядок слоёв…)" and "Редактор размонтируется по ошибке" as its costs and risks.

Judgement: A full-viewport Radix `Dialog` or `Sheet` content (`inset-0`, no overlay, `bg-background`) already traps focus, returns it to the "Version history" trigger, stacks `Escape` behind the nested `Select` and `AlertDialog` layers, hides the page from assistive technology, and portals above the 248 px app sidebar without unmounting the editor. The hand-made layer has to rebuild each of these, and it carries the unmount and `Escape`-order risks the spec itself lists. Keeping Radix removes most of the "Слои и `Escape`" risk and part of ticket 02, and decision 1 should say so.

Owner decision:

### 2. Ticket 02 is blocked by ticket 01, but under option A ticket 02 deletes the 960 px panel that ticket 01 fixes

Fact: The ticket table in the spec gives 01 as "история — 960 px … замер ширины в `pnpm e2e:history` на 1280×800" and 02 as "…`Sheet` истории удалён | Зависит от: 01". Owner decision 5 justifies 01 as "он нужен при любом исходе", which was written before option A was chosen.

Judgement: With A chosen and the hand-made layer of decision 1, the 960 px history panel and its width check exist only from the merge of 01 to the merge of 02. Only the comments-panel half of 01 (`document-comments-panel.tsx:426`, `sm:max-w-[420px]` losing to 384 px) outlives the epic. Either cut 01 down to the shared `sheet.tsx` fix plus the comments check and drop 02's dependency on it, or, if objection 1 is accepted, keep the dependency for its real reason: a full-viewport class on `SheetContent` loses to `data-[side=right]:w-3/4` and `sm:max-w-sm` in the same way the 960 px class does.

Owner decision:

### 3. The e2e suites that tickets 02–04 break are only rewritten in ticket 05, and nothing else catches the breakage

Fact: `e2e/history/history-restore.e2e.ts:284` and `e2e/version-diff/version-diff.e2e.ts:350` click "Back to history", which ticket 02 removes. Root `package.json:6` gives `"test": "vitest run && pnpm --filter @driftless/backend test"`, with no Playwright. The repository has no `.github/` folder, so no CI runs. The spec puts "`pnpm e2e:history` и `pnpm e2e:version-diff` переписаны под режим" in ticket 05 only.

Judgement: From the merge of 02 to the merge of 05, main carries two red end-to-end suites, and `pnpm test` stays green, so no check reports them. Tickets 03 (layout) and 04 (address, keys, reload after restore) are exactly the changes those suites would guard, and they land with no regression run. Each ticket should update the e2e steps it breaks (02: open, close and "Back to history"; 04: the reload after restore). Ticket 05 then keeps only the new scenarios: link and Back, the 955 KB measurement, dark-theme contrast and the docs.

Owner decision:

## Alternative

01: fix the right-side `SheetContent` base classes in `sheet.tsx`, check the comments panel at 420 px, and leave the history width check out. 02: turn the history `Sheet` into full-viewport Radix content with the 52 px bar, the 320 px list and the middle area, and update the "Back to history" and close steps of both e2e suites in the same ticket. 03: the middle area at document width, plus a `Side by side` check at 1280×800 inside `e2e:version-diff`. 04: the address and the keys, with the reload-after-restore step in `e2e:history`. 05: the link and Back scenario, the 955 KB measurement, dark-theme contrast and `docs/features/version-history.md`. The spec's own plan is no better on any point. It is only safer if a Radix modal turns out unable to hold the always-visible list, and nothing in the code suggests that it cannot.

## What the critic cannot know

The 384 px width is the spec's reading of compiled CSS. The critic did not run a browser, and ticket 01 is meant to measure it. The critic did not check whether `Ctrl/⌘+Alt+Shift+H` and `Alt+↑/↓` collide with browser or OS shortcuts on the owner's machines. It did not check whether Next 16's native `pushState` triggers an RSC request on this page. There is no product analytics, so how often history and "Side by side" are used, and on which window sizes, is not known. The epic has no ticket files yet (`epic-status` prints "no tickets"), so the review covers the ticket table in the spec only.
