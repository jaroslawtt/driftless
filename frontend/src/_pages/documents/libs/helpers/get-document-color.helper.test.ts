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

  it("известные id дают известные ключи: FNV-1a, как у цвета присутствия", () => {
    // Значения посчитаны отдельно от помощника: FNV-1a по кодам UTF-16,
    // остаток от деления на восемь.
    const fnv = (text: string): number => {
      let hash = 0x81_1c_9d_c5;

      for (const character of text) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
      }

      return hash;
    };

    // Сорок id подряд: один случайный совпал бы с ответом на любой хеш
    // с вероятностью 1/8.
    for (let index = 0; index < 40; index += 1) {
      const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

      expect(getDocumentColor(id)).toBe(DOCUMENT_COLORS[fnv(id) % 8]);
    }

    expect(getDocumentColor("")).toBe(DOCUMENT_COLORS[0x81_1c_9d_c5 % 8]);
  });

  it("палитра — восемь ключей", () => {
    expect(DOCUMENT_COLORS).toHaveLength(8);
  });
});
