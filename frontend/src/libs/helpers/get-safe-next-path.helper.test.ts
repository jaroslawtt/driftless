import { describe, expect, it } from "vitest";
import { getSafeNextPath } from "./get-safe-next-path.helper";

const ORIGIN = "https://app.test";

describe("getSafeNextPath", () => {
  it.each([
    "/",
    "/documents/1",
    "/share/abc?x=1",
    "/documents/new?draft=0b8f2c1e#top",
    // Закодированный слеш — часть пути, а не разделитель: хост не меняется.
    "/%2Fevil.com",
    "/%5Cevil.com",
  ])("принимает относительный путь %j", (value) => {
    expect(getSafeNextPath(value)).toBe(value);
  });

  it.each([
    ["протокол-относительный адрес", "//evil.com"],
    ["три слеша", "///evil.com"],
    ["обратный слеш после первого", "/\\evil.com"],
    ["абсолютный URL", "https://evil.com"],
    ["абсолютный URL с путём", "https://evil.com/share/abc"],
    ["javascript:", "javascript:alert(1)"],
    ["пустая строка", ""],
    ["путь без ведущего слеша", "documents/1"],
    ["ведущий пробел", " /documents/1"],
    ["обратный слеш в начале", "\\\\evil.com"],
    // Нераскодированная форма «//evil.com»: не начинается со слеша.
    ["закодированные слеши", "%2F%2Fevil.com"],
    ["путь с переводом строки", "/documents\n/1"],
    // Браузер выбрасывает табуляцию и перевод строки из адреса: без этой
    // проверки «/\t/evil.com» открылся бы как «//evil.com».
    ["табуляция между слешами", "/\t/evil.com"],
    ["перевод строки между слешами", "/\n/evil.com"],
    ["NUL", "/documents/1\u0000"],
    ["U+001F", "/documents/1\u001F"],
    ["DEL", "/documents/1\u007F"],
  ])("%s (%j) — null", (_, value) => {
    expect(getSafeNextPath(value)).toBeNull();
  });

  it.each([undefined, null, 1, ["/documents/1"], { path: "/" }])(
    "не строка (%j) — null",
    (value) => {
      expect(getSafeNextPath(value)).toBeNull();
    },
  );

  // Главное свойство: всё, что функция пропустила, браузер откроет на нашем же
  // origin.
  it.each([
    "/documents/1",
    "/%2F%2Fevil.com",
    "/ /evil.com",
    "/..//evil.com",
    "/@evil.com",
    "/share/abc?next=//evil.com",
  ])("пропущенный %j остаётся на том же origin", (value) => {
    const path = getSafeNextPath(value);

    expect(path).not.toBeNull();
    expect(new URL(path ?? "", ORIGIN).origin).toBe(ORIGIN);
  });
});
