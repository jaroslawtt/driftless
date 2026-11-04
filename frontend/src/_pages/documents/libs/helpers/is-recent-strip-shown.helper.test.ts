import { describe, expect, it } from "vitest";
import { isRecentStripShown } from "./is-recent-strip-shown.helper";

describe("isRecentStripShown", () => {
  it("All documents, порядок по умолчанию, без фильтров, больше шести — да", () => {
    expect(isRecentStripShown({ tab: "all", query: {}, total: 7 })).toBe(true);
    expect(isRecentStripShown({ tab: "all", query: {}, total: 500 })).toBe(
      true,
    );
  });

  it("шесть документов и меньше — нет: полоса повторила бы группу целиком", () => {
    expect(isRecentStripShown({ tab: "all", query: {}, total: 6 })).toBe(false);
    expect(isRecentStripShown({ tab: "all", query: {}, total: 0 })).toBe(false);
  });

  it("Archive и Trash — нет", () => {
    expect(isRecentStripShown({ tab: "archived", query: {}, total: 20 })).toBe(
      false,
    );
    expect(isRecentStripShown({ tab: "trashed", query: {}, total: 20 })).toBe(
      false,
    );
  });

  it("любой sort в адресе — нет", () => {
    for (const sort of ["title-asc", "edited-asc", "created-desc"] as const) {
      expect(
        isRecentStripShown({ tab: "all", query: { sort }, total: 20 }),
      ).toBe(false);
    }
  });

  it("edited, title и q — нет, каждый по отдельности", () => {
    expect(
      isRecentStripShown({ tab: "all", query: { edited: "7d" }, total: 20 }),
    ).toBe(false);
    expect(
      isRecentStripShown({ tab: "all", query: { title: "plan" }, total: 20 }),
    ).toBe(false);
    expect(
      isRecentStripShown({ tab: "all", query: { q: "plan" }, total: 20 }),
    ).toBe(false);
  });
});
