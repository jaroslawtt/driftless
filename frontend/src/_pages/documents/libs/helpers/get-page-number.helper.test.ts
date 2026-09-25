import { describe, expect, it } from "vitest";
import { getPageNumber } from "./get-page-number.helper";

describe("getPageNumber", () => {
  it("номер страницы из цифр проходит как есть", () => {
    expect(getPageNumber("1")).toBe(1);
    expect(getPageNumber("2")).toBe(2);
    expect(getPageNumber("40")).toBe(40);
  });

  it("без параметра, не число, ноль и повтор — первая страница", () => {
    expect(getPageNumber(undefined)).toBe(1);
    expect(getPageNumber("")).toBe(1);
    expect(getPageNumber("0")).toBe(1);
    expect(getPageNumber("-2")).toBe(1);
    expect(getPageNumber("1e1")).toBe(1);
    expect(getPageNumber("2.5")).toBe(1);
    expect(getPageNumber(" 2")).toBe(1);
    expect(getPageNumber("99999999999999999999")).toBe(1);
    expect(getPageNumber(["2", "3"])).toBe(1);
  });
});
