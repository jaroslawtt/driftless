import { describe, expect, it } from "vitest";
import { getNameParts } from "./get-name-parts.helper";

describe("getNameParts", () => {
  it("имя и фамилия: инициалы и имя с буквой фамилии", () => {
    expect(getNameParts("Yaroslav Buhaievskyi")).toEqual({
      initials: "YB",
      shortName: "Yaroslav B.",
    });
  });

  it("отчество и лишние пробелы не учитываются", () => {
    expect(getNameParts("  Grace  Brewster Hopper ")).toEqual({
      initials: "GH",
      shortName: "Grace H.",
    });
  });

  it("одно слово: одна буква и само слово", () => {
    expect(getNameParts("ada")).toEqual({ initials: "A", shortName: "ada" });
  });
});
