import { describe, expect, test } from "bun:test";
import { parseSnippet } from "./parse-snippet.helper";

const START = "";
const STOP = "";

describe("parseSnippet", () => {
  test("removes the marks and returns UTF-16 ranges", () => {
    expect(
      parseSnippet(`a ${START}plan${STOP} and ${START}tea${STOP}`),
    ).toEqual({
      text: "a plan and tea",
      matches: [
        [2, 6],
        [11, 14],
      ],
    });
  });

  test("counts an emoji as two units", () => {
    const result = parseSnippet(`😀 ${START}їжак${STOP}`);

    expect(result).toEqual({ text: "😀 їжак", matches: [[3, 7]] });
    expect(result?.text.slice(3, 7)).toBe("їжак");
  });

  test("null when nothing is marked or the text is blank", () => {
    expect(parseSnippet("no marks here")).toBeNull();
    expect(parseSnippet("")).toBeNull();
    expect(parseSnippet(`${START}${STOP}  `)).toBeNull();
  });

  test("ignores a stop with no start and an empty pair", () => {
    expect(parseSnippet(`${STOP}a ${START}${STOP}b ${START}c${STOP}`)).toEqual({
      text: "a b c",
      matches: [[4, 5]],
    });
  });
});
