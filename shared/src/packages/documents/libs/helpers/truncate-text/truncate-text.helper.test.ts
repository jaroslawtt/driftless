import { describe, expect, it } from "vitest";
import { truncateText } from "./truncate-text.helper";

// 7 code points: four people joined by ZWJ.
const FAMILY = "👨‍👩‍👧‍👦";
// 2 code points: two regional indicators.
const FLAG = "🇺🇦";
// 2 code points: a thumb and a skin-tone modifier.
const THUMB = "👍🏽";

describe("truncateText", () => {
  it("текст в пределах лимита возвращается как есть", () => {
    expect(truncateText({ value: `ab${FAMILY}`, maxLength: 9 })).toBe(
      `ab${FAMILY}`,
    );
    expect(truncateText({ value: "", maxLength: 3 })).toBe("");
  });

  it.each([
    ["семья", FAMILY],
    ["флаг", FLAG],
    ["оттенок кожи", THUMB],
  ])("эмодзи (%s) на границе не режется пополам", (_, emoji) => {
    expect(truncateText({ value: `abc${emoji}d`, maxLength: 4 })).toBe("abc");
  });

  it("эмодзи, целиком влезающее в лимит, остаётся", () => {
    expect(truncateText({ value: `a${FAMILY}bc`, maxLength: 8 })).toBe(
      `a${FAMILY}`,
    );
  });

  it("первая графема длиннее лимита режется по кодовым точкам", () => {
    const zalgo = `a${"́".repeat(10)}`;

    expect(truncateText({ value: zalgo, maxLength: 3 })).toBe(
      `a${"́".repeat(2)}`,
    );
  });
});
