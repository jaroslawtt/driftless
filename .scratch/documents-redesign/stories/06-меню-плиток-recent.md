# Code story — documents-redesign 06: Меню «…» у плиток полосы «Recent» (frontend)

Kind: pr · Epic: documents-redesign · Ticket: 06 · PR: - · Language: en

## 1. What was wrong
The "Recent" strip on the Documents screen (the first six documents above the date groups) had no
"…" menu: ADR-0015 decision 3 left the menu only on the same document's tile in the group below,
to avoid a second Tab stop per document. The owner decided on 2026-11-18 that the user's own tiles
in the strip get the same menu (Move to…, Archive, Move to Trash); a shared document's tile still
gets none.
- Requirement: [Суть](../issues/06-меню-плиток-recent.md#суть)

## 2. The strip tile renders the group tile's menu, after its title
Code: `frontend/src/_pages/documents/libs/components/recent-strip/recent-strip.tsx:159-165` · key lines: 159, 160, 163
```tsx
              {document.sharing === null && (
                <DocumentRowMenu
                  tab={tab}
                  document={document}
                  className="absolute top-2 right-2 z-10 border bg-background/90 opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                />
              )}
```
- What it does: for the user's own document (`sharing === null`) it renders the unchanged
  `DocumentRowMenu` with the screen's tab, so the items, the toast, Undo, the screen lock and the
  focus on the `h1` all come from the same `DocumentActionsProvider` as the group tile's. The
  button is the `li`'s last child: after the title link in the document order, outside the `<a>`,
  and `z-10` above the link's `::after`. It is drawn at `top-2 right-2`, which is on the 52px colour
  band, so the title row keeps its whole width and the 168px tile keeps its size. The visibility
  classes are the group tile's (hover, `focus-visible`, `[@media(hover:none)]`; the open state is in
  `DocumentRowMenu` itself).
- Why here: the ticket names `recent-strip/` and says to reuse `DocumentRowMenu` and the provider
  unchanged. Putting the button after the link rather than inside the band (which comes before the
  link) was decided in the browser check: inside the band, Tab went from a title to the next tile's
  "…" (ticket, «Результат»).
- Without it: the strip has no actions; with the button inside the band, keyboard and screen-reader
  users would meet each tile's menu before its title.
- Requirement: [Критерии приёмки, items 1–3](../issues/06-меню-плиток-recent.md#критерии-приёмки)
- Risks and test gaps: visibility is checked by classes in jsdom (no CSS there); real opacity on
  hover, keyboard focus and `hover: none` was checked once in headless Chromium, not in Firefox or
  Safari.

## 3. The strip learns the tab from its parent
Code: `frontend/src/_pages/documents/libs/components/recent-documents/recent-documents.tsx:109-111` · key lines: 110
```tsx
      {isRecentShown && (
        <RecentStrip tab={tab} documents={documents} owner={owner} />
      )}
```
- What it does: passes the card view's `tab` to `RecentStrip`, which hands it to `DocumentRowMenu`
  (the menu reads `DOCUMENTS_TAB_ACTIONS[tab]`).
- Why here: `DocumentRowMenu` takes the tab as a prop; the strip is shown only on "All documents"
  (`isRecentStripShown`), so the actions are always that tab's. Passing it rather than hard-coding
  `all` is not recorded beyond matching `DocumentTile`'s props.
- Without it: `RecentStrip` would not compile against `DocumentRowMenu`'s props.
- Requirement: [Критерии приёмки, item 1](../issues/06-меню-плиток-recent.md#критерии-приёмки)
- Risks and test gaps: none beyond step 2.

## 4. Page tests pick the group tile's or row's button
Code: `frontend/src/_pages/documents/documents.test.tsx:1696-1711` · key lines: 1702, 1703, 1704, 1707
```tsx
  // The "…" of the group tile or the table row. A document among the first
  // six also has one on its tile of the "Recent" strip (documents-redesign/06),
  // which the strip's own tests cover.
  const getRowMenuButton = (title: string): HTMLElement => {
    const [button, ...rest] = screen
      .getAllByRole("button", { name: `More options for ${title}` })
      .filter(
        (candidate) => candidate.closest("[data-slot=recent-strip]") === null,
      );

    if (button === undefined || rest.length > 0) {
      throw new Error(`expected one "…" of ${title} outside the strip`);
    }

    return button;
  };
```
- What it does: the page tests of row actions now look for "More options for <title>" outside the
  strip, since the first six documents have two such buttons, and fail loudly if there is not
  exactly one.
- Why here: the helper is shared by the existing row-menu tests; the strip's own menu has its tests
  in `recent-strip.test.tsx` and in the page test "Move to Trash из меню полосы".
- Without it: `getByRole` throws on two matches and ten existing tests fail.
- Requirement: [Тесты (сначала падают)](../issues/06-меню-плиток-recent.md#тесты-сначала-падают)
- Risks and test gaps: not recorded.

## 5. How it was checked
`pnpm lint && pnpm typecheck && pnpm test` exit 0; `gate fast` exit 0; `pnpm exec vitest run` of
`recent-strip.test.tsx` and `documents.test.tsx` exit 0 (299 tests). Five of the new strip tests
failed before the change. Headless Chromium against my own servers on 127.0.0.1:3200/3201 with a
throwaway user (deleted afterwards): hover shows the "…", the menu opens with the three items,
Move to Trash removes the document and Undo brings it back, focus lands on the `h1` as from a group
tile, Tab goes title → its "…", and with `hover: none` the buttons are always visible.

## Check yourself
1. Why is the menu the `li`'s last child and not inside the colour band where it is drawn?
   - Answer: the band comes before the title link in the DOM, so Tab and a screen reader would reach
     the menu before its title; as the last child it follows the title and is still positioned on
     the band.
   - Lines: `frontend/src/_pages/documents/libs/components/recent-strip/recent-strip.tsx:159-165`
2. Why did the page tests' `getRowMenuButton` have to change?
   - Answer: each of the first six documents now has two "More options for <title>" buttons, one in
     the strip and one in the group; the helper keeps meaning "the group tile or table row" by
     dropping the strip's.
   - Lines: `frontend/src/_pages/documents/documents.test.tsx:1696-1711`
