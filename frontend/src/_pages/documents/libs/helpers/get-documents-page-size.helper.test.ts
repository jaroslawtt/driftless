import { describe, expect, it } from "vitest";
import { getDocumentsPageSize } from "./get-documents-page-size.helper";

describe("getDocumentsPageSize", () => {
  it.each([
    ["10", 10],
    ["25", 25],
    ["50", 50],
  ])("cookie %j reads as %d rows", (value, pageSize) => {
    expect(getDocumentsPageSize(value)).toBe(pageSize);
  });

  it("no cookie is the default, 10", () => {
    expect(getDocumentsPageSize(undefined)).toBe(10);
  });

  it.each([
    [""],
    ["8"],
    ["100"],
    ["0"],
    ["-25"],
    ["025"],
    [" 25"],
    ["25 "],
    ["25.0"],
    ["2.5e1"],
    ["abc"],
  ])("unknown value %j is the default, 10", (value) => {
    expect(getDocumentsPageSize(value)).toBe(10);
  });
});
