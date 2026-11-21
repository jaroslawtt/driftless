# Code story — dark-theme 01: Спайк механизма темы и тёмной палитры, ADR-0028: тёмная тема (docs)

Kind: pr · Epic: dark-theme · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

The epic wants a dark theme, but nobody had checked that a script of our own in the page head sets it before the
first paint on the Documents page, in the editor and in the service-worker offline shell. The dark palette (96
colour tokens, 65 of them the project's own) had no values or contrast figures against the softer background the
owner chose, and the 50 `dark:` variants of the shadcn components had never been recomputed. This ticket proves the
mechanism with a throwaway prototype and records the palette and the figures in ADR-0028, plus a script that
computes them. No product code changes.

- Requirement: [Суть](../issues/01-спайк-механизма-палитры-и-adr.md#суть)

## 2. The mechanism is a few lines in the head, and it was shown to work

Code: `docs/adr/0028-dark-theme.md:19-29` · key lines: 20, 21

````js
```js
try {
  var k = localStorage.getItem("driftless-theme");
  var d =
    k === "dark" ||
    (k === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (d) {
    var r = document.documentElement;
    r.classList.add("dark");
    r.style.colorScheme = "dark";
  }
````

- What it does: reads the `driftless-theme` key, adds the `dark` class and `colorScheme` to `<html>` before
  anything is painted; a storage error leaves the light theme. The prototype built with it showed a dark first
  frame with hydration held, a dark offline shell, and no console errors; `next-themes` 0.4.6 passed too and was
  still rejected on cost.
- Why here: the ticket (item 1 of the work) asks for this prototype and for the reasons `next-themes` is rejected
  or accepted, recorded in the ADR.
- Without it: the epic's later tickets would build on a mechanism nobody had run against the offline shell, where
  the first render must not read the browser (React error 418).
- Requirement: [Срез работ, item 1](../issues/01-спайк-механизма-палитры-и-adr.md#срез-работ)
- Risks and test gaps: the offline shell's first frame was not checked with JavaScript held back, because
  `page.route` does not see answers served by the service worker; `next dev`, Safari and Firefox were not tried.

## 3. Contrast is computed by the WCAG 2 formula, not looked at

Code: `.scratch/dark-theme/contrast.mjs:92-104` · key lines: 92, 98

```js
const luminance = ({ rgb }) => {
  const [r, g, b] = rgb.map((channel) => decode(channel / 255));

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (first, second) => {
  const [high, low] = [luminance(first), luminance(second)].sort(
    (x, y) => y - x,
  );

  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};
```

- What it does: turns the colours it parsed (OKLCH or hex) into relative luminance and the ratio of two of them;
  the same script reads the light values from `globals.css`, holds the dark ones, and prints 148 pairs per theme
  with their thresholds, exiting 1 when one is below.
- Why here: the ticket (items 3 and 5) names the script `.scratch/dark-theme/contrast.mjs` and asks it to
  reproduce the light figures written in `globals.css` comments; it does so to 0.01 (one figure, `code-title`, is
  6.7435 where the comment says 6.73).
- Without it: the ADR's palette table would be unchecked numbers, and ticket 02's contrast test would have no
  reference to be compared with.
- Requirement: [Срез работ, items 3 and 5](../issues/01-спайк-механизма-палитры-и-adr.md#срез-работ)
- Risks and test gaps: not recorded; the script has no unit tests, its check is the reproduction of the light
  figures.

## 4. Part of the shadcn `dark:` variants fall below the threshold

Code: `docs/adr/0028-dark-theme.md:222-222` · key lines: 222

```md
- **Ниже порога текста 4.5:1 (4).** `dark:bg-destructive/20` у `badge` и `button` и `dark:data-[variant=destructive]:focus:bg-destructive/20` у `dropdown-menu`: текст `destructive` 4.69:1 на фоне, 4.23:1 на карточке и всплывающем окне; `dark:hover:bg-destructive/30` у `button` 3.88:1 / 3.53:1. Правка тикета 02: `/15` (5.11:1 и 4.60:1), наведение с `/15` на светлом тексте `foreground` или тем же `/15` плюс подчёркивание; поверхность каждого случая тикет 02 проверяет скриптом.
```

- What it does: records that, on the new base, 21 of the 50 `dark:` variants are below their threshold (17
  error rings and borders, 4 destructive fills under text), 29 are fine, and says what ticket 02 changes.
- Why here: the ticket (item 4 of the work) asks for this recalculation in the ADR.
- Without it: ticket 02 would find the failures one by one while the theme is already switched on for explicit
  keys.
- Requirement: [Срез работ, item 4](../issues/01-спайк-механизма-палитры-и-adr.md#срез-работ)
- Risks and test gaps: the figures were computed in a scratch script from the components' class names, not by the
  contrast script, and the destructive colour was clipped to sRGB; ticket 02 checks each surface with its test.

## 5. What was deliberately not changed

No `globals.css`, component, `layout.tsx` or `CLAUDE.md` edit (tickets 02-06). ADR-0009, 0010, 0015, 0019 and 0027
are not edited; the new ADR refines their "light theme only" notes. The prototype is not in the diff.

## 6. How it was checked

`node .scratch/dark-theme/contrast.mjs` exit 0 (148 pairs per theme, none below threshold, light figures
reproduced); the prototype ran on production builds of the frontend with Playwright Chromium on its own ports
against `driftless_test`, its throwaway users removed; `pnpm lint` exit 0.

## 7. What review found and what remains

> VERIFIED
> Consider: none
> Noted: the 21 below-threshold dark: variants of ADR-0028 decision 15 come from a scratch script outside the PR; ticket 02 re-checks each surface with its own test.
> Dismissed: none
> Review depth: low — default: the profile has no review.depth.wave
> Review tokens: 204720
> Could not verify: the prototype results (first frame dark with hydration held, 0 console errors in 11 loads, next-themes); the prototype branch was discarded.
> Could not verify: the 21-below-threshold count of decision 15; it came from a scratch script outside the PR.

## Check yourself

1. Why does the ADR reject `next-themes` although the prototype on it also showed a dark first frame?
   Answer: because of its cost (a client provider around the tree, the version range, and the staged rule of
   decision 3 described by its parameters), not because it failed.
   Lines: `docs/adr/0028-dark-theme.md:19-29`
2. What does the prototype not prove about the offline shell?
   Answer: the first frame with JavaScript deliberately held back; only the class on the first paint was seen.
   Lines: `docs/adr/0028-dark-theme.md:19-29`
3. Why is the contrast not rounded to 8 bits per channel?
   Answer: the figures in the `globals.css` comments were not, and the script has to reproduce them to 0.01.
   Lines: `.scratch/dark-theme/contrast.mjs:92-104`
