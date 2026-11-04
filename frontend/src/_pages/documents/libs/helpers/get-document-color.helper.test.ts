import { describe, expect, it } from "vitest";
import { DOCUMENT_COLORS } from "../constants/constants";
import { getDocumentColor } from "./get-document-color.helper";

describe("getDocumentColor", () => {
  it("один id — один ключ при каждом вызове", () => {
    const id = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";

    expect(getDocumentColor(id)).toBe(getDocumentColor(id));
  });

  it("ключ — из палитры документа", () => {
    for (let index = 0; index < 50; index += 1) {
      expect(DOCUMENT_COLORS).toContain(getDocumentColor(crypto.randomUUID()));
    }
  });

  it("на 200 случайных id встречаются все ключи: хеш не залипает", () => {
    const seen = new Set<string>();

    for (let index = 0; index < 200; index += 1) {
      seen.add(getDocumentColor(crypto.randomUUID()));
    }

    expect([...seen].toSorted()).toEqual([...DOCUMENT_COLORS].toSorted());
  });

  it.each([
    ["00000000-0000-4000-8000-000000000000", "teal"],
    ["00000000-0000-4000-8000-000000000001", "purple"],
    ["3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b", "indigo"],
    ["ffffffff-ffff-4fff-bfff-ffffffffffff", "red"],
    ["a", "orange"],
    ["00000000-0000-4000-8000-000000000004", "green"],
    ["00000000-0000-4000-8000-000000000005", "pink"],
    ["00000000-0000-4000-8000-000000000007", "blue"],
  ])("id %s — ключ %s, записанный заранее", (id, expected) => {
    // Ответы посчитаны отдельно от помощника, скриптами на node и на
    // python (FNV-1a по кодам UTF-16, остаток от деления на восемь), и
    // вставлены как есть: другой хеш, другая смесь или другой порядок
    // палитры дают другой ключ.
    expect(getDocumentColor(id)).toBe(expected);
  });

  it("палитра — восемь ключей", () => {
    expect(DOCUMENT_COLORS).toHaveLength(8);
  });
});
