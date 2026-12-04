import { describe, expect, it } from "vitest";
import { getPageSizeNavigation } from "./get-page-size-navigation.helper";

describe("getPageSizeNavigation", () => {
  it.each([
    // Nothing in flight: another page replaces the URL, the same page is
    // read again.
    ["no navigation, another page", 4, 4, 2, 2, false],
    ["no navigation, the same page", 1, 1, 1, null, true],
    // In flight to page 2 (4 at 10 → 25): 50 needs page 1, a new
    // navigation cancels the pending one.
    ["in flight, another page", 4, 2, 1, 1, false],
    // In flight to page 1 (3 at 10 → 25): 50 also needs page 1, so the
    // pending URL stays and is read again after it lands.
    ["in flight, the pending page", 3, 1, 1, null, true],
    // In flight to page 2 (4 at 10 → 25), then back to 10: page 4, the
    // page on screen. A refresh alone would read page 2 at 10 (rows
    // 11–20) and lose row 31; the replace cancels page 2 and the refresh
    // reads page 4 with the new cookie.
    ["in flight, back to the page on screen", 4, 2, 4, 4, true],
  ] as const)(
    "%s: page %i, URL heading for %i, needs %i → replace %s, refresh %s",
    (_name, page, urlPage, nextPage, replacePage, refresh) => {
      expect(getPageSizeNavigation({ page, urlPage, nextPage })).toEqual({
        replacePage,
        refresh,
      });
    },
  );
});
