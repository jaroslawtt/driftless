import { describe, expect, test } from "bun:test";
import { getSearchTsquery } from "./get-search-tsquery.helper";

describe("getSearchTsquery", () => {
  test("quotes each word as a lower-case prefix and joins them with &", () => {
    expect(getSearchTsquery("Plan Q4")).toBe("'plan':* & 'q4':*");
    expect(getSearchTsquery("Їжак ґанок")).toBe("'їжак':* & 'ґанок':*");
  });

  test("leaves no operator or quote of the user's text in the string", () => {
    expect(getSearchTsquery("a | b & !c <-> (d) e:* 'f' \\g")).toBe(
      "'a':* & 'b':* & 'c':* & 'd':* & 'e':* & 'f':* & 'g':*",
    );
  });

  test("null when q has no word", () => {
    expect(getSearchTsquery("++")).toBeNull();
    expect(getSearchTsquery("!!! ???")).toBeNull();
  });

  test("keeps the first ten words", () => {
    const words = Array.from({ length: 12 }, (_, index) => `w${index}`);

    expect(getSearchTsquery(words.join(" "))?.split(" & ")).toHaveLength(10);
  });
});
