import { describe, expect, it } from "vitest";
import { normalizeLine } from "./normalize-line.helper";

describe("normalizeLine", () => {
  it("схлопывает пробелы и управляющие символы в один пробел", () => {
    expect(normalizeLine("  a\n\t b\u0000c  ")).toBe("a b c");
  });

  it("убирает невидимые символы формата: ZWSP, BOM, метки направления", () => {
    expect(normalizeLine("​a﻿b‏c")).toBe("abc");
  });

  it("оставляет ZWJ: эмодзи-последовательность не распадается", () => {
    expect(normalizeLine("👨‍👩‍👧‍👦")).toBe("👨‍👩‍👧‍👦");
  });

  it("убирает ZWJ и ZWNJ по краям строки: там они ничего не соединяют", () => {
    expect(normalizeLine("‍ a‍b ‌")).toBe("a‍b");
    expect(normalizeLine("‍‌‍")).toBe("");
  });

  it("оставляет ZWNJ: персидское слово пишется как задумано", () => {
    expect(normalizeLine("می‌خواهم")).toBe("می‌خواهم");
  });
});
