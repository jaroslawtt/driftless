import { describe, expect, it } from "vitest";
import { getPageForPageSize } from "./get-page-for-page-size.helper";

describe("getPageForPageSize", () => {
  it.each([
    // The first page stays the first.
    [1, 10, 25, 1],
    [1, 50, 10, 1],
    // Rows 11–20 at 10: row 11 is on page 1 at 25 and at 50.
    [2, 10, 25, 1],
    [2, 10, 50, 1],
    // Rows 31–40 at 10: row 31 is on page 2 at 25 (rows 26–50).
    [4, 10, 25, 2],
    // Rows 51–75 at 25: row 51 is on page 6 at 10 (rows 51–60).
    [3, 25, 10, 6],
    // Rows 26–50 at 25: row 26 is on page 1 at 50 (rows 1–50).
    [2, 25, 50, 1],
    // Rows 51–100 at 50: row 51 is on page 3 at 25 (rows 51–75).
    [2, 50, 25, 3],
    // The same size keeps the page.
    [7, 25, 25, 7],
  ])(
    "page %d at %d rows, switched to %d rows, is page %d",
    (page, pageSize, nextPageSize, expected) => {
      expect(getPageForPageSize({ page, pageSize, nextPageSize })).toBe(
        expected,
      );
    },
  );

  it("the first row on screen is on the new page", () => {
    for (const pageSize of [10, 25, 50]) {
      for (const nextPageSize of [10, 25, 50]) {
        for (let page = 1; page <= 12; page += 1) {
          const firstRow = (page - 1) * pageSize + 1;
          const nextPage = getPageForPageSize({
            page,
            pageSize,
            nextPageSize,
          });

          expect(firstRow).toBeGreaterThan((nextPage - 1) * nextPageSize);
          expect(firstRow).toBeLessThanOrEqual(nextPage * nextPageSize);
        }
      }
    }
  });
});
