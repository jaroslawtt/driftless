import { describe, expect, it } from "vitest";
import { countWords } from "./count-words.helper";

describe("countWords", () => {
  it.each([
    ["", 0],
    ["   \n\n  ", 0],
    ["Weekly plan", 2],
    ["  Thursday standup moves to 11:00  ", 5],
    ["Priorities\n\nSend the revised estimate", 5],
    ["twice, it either", 3],
    // Отдельно стоящие тире и маркеры — не слова.
    ["Plan — draft - review – ship", 4],
    ["• * … ...", 0],
    ["Ünïcode слова 42", 3],
  ])("%j — %i", (text, count) => {
    expect(countWords(text)).toBe(count);
  });
});
