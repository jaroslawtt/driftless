# Code story — dark-theme 05: Включение для всех: System по умолчанию, «Appearance» и «Theme»

Kind: pr · Epic: dark-theme · Ticket: 05 · PR: - · Language: en

## 1. What was wrong
The theme script and the store treated only an explicit `dark` as dark, and nothing let a user choose; the `system` branch was built but off. A device with a dark OS and no key got the light theme, and there was no switch.
- Requirement: [Суть](../issues/05-включение-system-и-переключатель.md#суть)

## 2. The head script follows the OS
Code: `frontend/src/libs/helpers/get-theme-script.helper.ts:22-33` · key lines: 22, 33
```ts
  return `(function () {
  var value = null;
  try { value = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}); } catch (error) {}
  var isDark = value === "dark";
  if (value !== "dark" && value !== "light") {
    try { isDark = matchMedia(${JSON.stringify("(prefers-color-scheme: dark)")}).matches; } catch (error) {}
  }
  var root = document.documentElement;
  if (isDark) {
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  }
```
- What it does: reads the key (a throwing storage counts as no key), and for anything but `light` or `dark` asks `matchMedia("(prefers-color-scheme: dark)")`; a dark result sets the class and `color-scheme`.
- Why here: the ticket names the script module; why junk values follow the OS rather than staying light is my choice, recorded in the ticket's result section.
- Without it: a dark-OS user without a key stays on the light theme and the first paint flashes.
- Requirement: [Срез работ, 1](../issues/05-включение-system-и-переключатель.md#срез-работ)
- Risks and test gaps: the test runs the script text against fakes, not in a browser; no real-browser check was run.

## 3. The store applies the theme and follows the OS
Code: `frontend/src/libs/packages/theme/theme.ts:72-87` · key lines: 72, 87
```ts
const applyTheme = (): void => {
  const root = document.documentElement;
  const theme = getResolvedTheme();
  const isDark = theme === "dark";

  if (root.classList.contains("dark") !== isDark) {
    pauseTransitions();
    root.classList.toggle("dark", isDark);
  }

  root.style.colorScheme = isDark ? "dark" : "light";

  for (const tag of document.querySelectorAll(META_SELECTOR)) {
    tag.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }
};
```
- What it does: resolves the choice (System through `matchMedia`), toggles `dark` after pausing transitions for a frame, sets `color-scheme` and rewrites the `theme-color` tags.
- Why here: the ticket names the store; the two-frame transition pause is from ADR-0028, decision 5 as named in the ticket's slice 3.
- Without it: switching would animate every colour, and an OS change in System would not repaint.
- Requirement: [Срез работ, 3](../issues/05-включение-system-и-переключатель.md#срез-работ)
- Risks and test gaps: the OS `change` and the `storage` listeners live only while a component is subscribed (the user menu is on every page with the sidebar, so in practice always); a page without the menu would not follow.

## 4. Subscriptions for OS changes and other tabs
Code: `frontend/src/libs/packages/theme/theme.ts:99-111` · key lines: 99, 111
```ts
const subscribeToTheme = (listener: Listener): (() => void) => {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyTheme();
      listener();
    }
  };
  const onSystemChange = (): void => {
    if (getThemeChoice() === "system") {
      applyTheme();
      listener();
    }
  };
```
- What it does: on a `storage` event for the key and on an OS `change` while in System it applies the theme and tells the subscriber.
- Why here: the ticket asks for following the OS in System and for other tabs; why the apply sits in the subscriber is not recorded beyond the ticket's result note.
- Without it: another tab or an OS switch would leave the page stale.
- Requirement: [Срез работ, 1-2](../issues/05-включение-system-и-переключатель.md#срез-работ)
- Risks and test gaps: jsdom has no `matchMedia`; the tests fake it.

## 5. What was deliberately not changed
The `color-literals.test.ts` allow-list stays at five files, the account does not store the choice (out of the ticket), and the vendored `ui/sonner.tsx` got only a local patch to read the resolved theme.

## 6. How it was checked
- `pnpm lint` exit 0, `pnpm typecheck` exit 0, `pnpm test` exit 0, `gate fast` exit 0.
- `grep -rn "next-themes" frontend/src frontend/package.json` is empty.

## 7. What review found and what remains

Round 1:

> REJECTED: [med] frontend/src/libs/helpers/get-theme-script.helper.ts:37-51 with frontend/src/libs/packages/theme/theme.ts:56-67 — for 10 s after load the head script's MutationObserver on document.head repaints every meta[name=theme-color] with the colour captured at load; pauseTransitions() appends and removes a <style> in <head>, which fires that observer and reverts what applyTheme just set. Loaded dark, OS switched to light 2.5 s later: the class and color-scheme go light, the three theme-color tags stay #161616 (reproduced in Playwright on a production build; at 13 s the same switch gives #ffffff). The same path applies to a choice in Appearance or Theme within the first 10 s.
> Consider: none
> Noted: [low] after a reload the page holds three theme-color meta tags (React adds one at hydration); the head script rewrites all of them.
> Dismissed: none
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 201544
> Could not verify: a Sonner toast in each theme; storage propagation from another tab in a real browser (a unit test covers it); the hydrateRoot test of the Appearance section was not run separately (it is inside the green gate).

Round 2, after the rework d61ce57 (the head script's `paint` reads the theme state when it runs):

> VERIFIED: rework d61ce57 fixes item 1 — frontend/src/libs/helpers/get-theme-script.helper.ts:41-50 now reads the state when paint runs (dark class on <html> → #161616, an explicit "light" in storage → #ffffff, System light → tags left to applyTheme), so a <head> mutation from pauseTransitions() no longer reverts the store's colour; theme.test.tsx runs the real script against jsdom's document with the observer alive and checks an OS switch and two settings choices after a <head> mutation (the old captured colour fails the first case). Gate fast green on d61ce57.
> Consider: none
> Noted: none
> Dismissed: none
> Review depth: low — second round, rework diff only (f681197..d61ce57)
> Review tokens: 0
> Could not verify: the fix was not reproduced in a real browser on a production build; jsdom covers the same sequence.

## Check yourself
1. Why does choosing System remove the key instead of writing `system`?
   - Answer: no key already means System in both the script and the store, so one state has one representation.
   - Lines: frontend/src/libs/packages/theme/theme.ts:130-136
2. Why must the script and the store agree on what a junk value means?
   - Answer: the script paints before React; a disagreement would flash one theme and switch to the other at hydration.
   - Lines: frontend/src/libs/helpers/get-theme-script.helper.ts:25-28
