import { describe, expect, test } from "bun:test";
import { escapeLikePattern } from "./escape-like-pattern.helper";

describe("escapeLikePattern", () => {
  test.each([
    ["100%", "100\\%"],
    ["a_b", "a\\_b"],
    ["C:\\path", "C:\\\\path"],
    // The backslash first: escaping it after % would double the escape.
    ["\\%_", "\\\\\\%\\_"],
    ["Weekly plan", "Weekly plan"],
    ["", ""],
  ])("%s", (input, expected) => {
    expect(escapeLikePattern(input)).toBe(expected);
  });
});
