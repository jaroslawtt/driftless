# Critic: dark-theme — 2026-11-21

Plan: `.scratch/dark-theme/spec.md`
Verdict: Split — ticket 02 turns the dark theme on for every user whose OS is dark, while the document palettes (ticket 03) and the off-token colours (ticket 04) are still light-only, so ticket 02 should be cut into the mechanism and the switch-on, with the switch-on moved after 03 and 04.

## Objections

### 1. Ticket 02 makes the unfinished dark theme visible to every user with a dark OS until tickets 03 and 04 merge

Fact: `.scratch/dark-theme/spec.md:210` puts into ticket 02 the head script, the System default, the "Appearance" section and the "Theme" menu, but only "тёмные значения интерфейсных токенов". The document palettes (`highlight-*`, `callout-*`, `code-*`, `presence-*`, `diff-*`, `comment-highlight*`) wait for ticket 03 (`:211`). The sign-up avatars, shadows and overlays wait for ticket 04 (`:212`). The spec measured what the light tokens give over the dark base (`:22–28`): white text on `highlight-yellow` 1.11:1, on `callout-info` 1.00:1, `code-string` 1.18:1. It also says (`:186–187`) that with System as default, users with a dark OS "сразу увидят тёмную тему".

Judgement: Each ticket merges to main on its own, so between the merges of 02 and 04 main has a dark theme where highlighted text, callouts and code are unreadable. The epic's own threshold (decision 10) fails on that branch state, and nobody chose it. Cut ticket 02 in two. Part one: the mechanism and interface tokens, with the script honouring only an explicit `dark` key and the default still Light. Part two: the System default and the two switch entries, placed after 03 and 04 (or folded into 05).

Owner decision: accepted into the spec 2026-11-21 (ticket 02 cut: the mechanism with Light as the default in 02, System and the two switches in ticket 05 after 03 and 04), decided without the owner.

### 2. Ticket 02 plans a new contrast test while two tests already read `globals.css` and compute WCAG contrast, and both read only the first match of a token

Fact: `frontend/src/_pages/documents/libs/components/documents-table-row/access-contrast.test.ts:14–24` reads `--name: oklch(L 0 0);` with `RegExp.exec` (first match) and checks `--muted-foreground` against `--background` and `--row-selected` at 4.5:1. `frontend/src/_pages/documents/libs/constants/document-colors.test.ts:12–40` reads `--name: #rrggbb;` the same way, computes WCAG 2 sRGB luminance and checks each `--document-<key>` on its `-tint` at 4.5:1, plus the figures written in the comments. The spec (`:124–126`, `:210`) has ticket 02 add a new vitest that "читает `globals.css`, разбирает `:root` и `.dark`" and does not name either existing test.

Judgement: When `.dark` gets `--document-*` and `--muted-foreground` values, the two existing tests keep passing on the `:root` values and say nothing about the dark ones. Readers will take them as covering both themes. The new pair test should replace or absorb them: share one parser and one luminance function, and move the document-letter pairs and the "Owner"-in-Access pairs into its list. Otherwise the project ends up with three contrast checks, two of them blind to the theme the epic adds. This changes ticket 02's scope, not the order of the tickets.

Owner decision: accepted into the spec 2026-11-21 (ticket 02: `theme-contrast.test.ts` replaces `access-contrast.test.ts` and `document-colors.test.ts`), decided without the owner.

### 3. Ticket 04's colour-literal scan test, as its allowed list is written, fails on the hex values that decision 12 keeps in the code

Fact: `.scratch/dark-theme/spec.md:212` allows only the Google logo, the library caret colour (`document-collaboration-caret.extension.ts:18`, `const CARET_LIBRARY_COLOR = "#000000";`) and `manifest.ts`. Decision 12 (`:131–133`) keeps `viewport.themeColor` in `app/layout.tsx` as two hex entries, today `themeColor: "#ffffff"` at `app/layout.tsx:50`, and has the head script write colours into `meta name="theme-color"`. `document-highlight.extension.ts:11` and `:42` hold `#ff0` in comments.

Judgement: The acceptance check of ticket 04 contradicts the code ticket 02 is told to write, so the implementer of 04 either widens the list without a recorded reason or the check goes red. Name `app/layout.tsx`, the head-script module and comment lines (or a rule that skips comments) in the allowed list now. It costs one line in the spec.

Owner decision: accepted into the spec 2026-11-21 (ticket 04: the allowed list names `app/layout.tsx` and the head-script module, comments are skipped), decided without the owner.

## Alternative

The same five tickets, with ticket 02 cut. 02a: the head script, the theme store, `color-scheme`, light print, `themeColor`, interface tokens, the light `--muted-foreground` and the shared contrast test that replaces the two existing ones. The script applies `dark` only for an explicit stored `dark` key, the default is Light and no UI entry is drawn. 03 and 04 as written. 02b, after 03 and 04: System as the default, "Appearance" in `/settings` and "Theme" in `UserMenu`. Then 05. Main never shows a half-dark theme to anyone who did not ask for it. The owner can still try the dark theme early by setting the key by hand. The spec's order is better only if each ticket does not reach main before the next one is ready, and the spec says nothing about that.

## What the critic cannot know

- There is no product analytics: the share of users whose OS is set to dark, who would see the unfinished theme between the merges, is unknown.
- Whether React 19.2 under Next 16 logs "Encountered a script tag while rendering React component" for an inline `<script>` rendered by the root layout (a server component) was not checked. Ticket 01's prototype, which looks for console errors, is where that shows.
- The counts in the spec (96 colour tokens, 65 own, 58 with contrast figures, 50 `dark:` variants in 12 files) were not recounted. The quoted lines that were opened (`globals.css:5`, `:116–117`, `:279–311`, `sonner.tsx`, `app/layout.tsx:50`, `manifest.ts:14–15`, `auth-aside/03`, `HANDOFF.md:98–99`, `:176–177`) say what the spec says.
