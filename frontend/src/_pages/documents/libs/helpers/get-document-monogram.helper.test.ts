import { describe, expect, it, vi } from "vitest";
import { getDocumentMonogram } from "./get-document-monogram.helper";

describe("getDocumentMonogram", () => {
  it("первая буква названия — заглавная", () => {
    expect(getDocumentMonogram("weekly plan")).toBe("W");
    expect(getDocumentMonogram("Untitled")).toBe("U");
  });

  it("буква с диакритикой остаётся буквой", () => {
    expect(getDocumentMonogram("Éclair")).toBe("É");
    expect(getDocumentMonogram("éclair")).toBe("É");
  });

  it("эмодзи — одна графема, а не половина суррогатной пары", () => {
    expect(getDocumentMonogram("🚀 Launch")).toBe("🚀");
  });

  it("флаг из двух кодовых точек — одна графема", () => {
    expect(getDocumentMonogram("🇺🇦 Ukraine")).toBe("🇺🇦");
  });

  it("регистр не зависит от языка страницы: «iris» остаётся «I», когда язык по умолчанию — турецкий", () => {
    const original = String.prototype.toLocaleUpperCase;
    const spy = vi
      .spyOn(String.prototype, "toLocaleUpperCase")
      .mockImplementation(function (this: string, locales) {
        // Как браузер с турецким языком: без языка в вызове — "tr".
        return original.call(this, locales ?? "tr");
      });

    try {
      expect("iris".toLocaleUpperCase()).toBe("İRİS");
      expect(getDocumentMonogram("iris")).toBe("I");
      expect(getDocumentMonogram("ßeta")).toBe("SS");
    } finally {
      spy.mockRestore();
    }
  });

  it("пробелы в начале пропускаются; пустое название — «U»", () => {
    expect(getDocumentMonogram("  plan")).toBe("P");
    expect(getDocumentMonogram("")).toBe("U");
    expect(getDocumentMonogram("   ")).toBe("U");
  });

  it("невидимые знаки в начале пропускаются: нулевой пробел, BOM, нулевой соединитель", () => {
    expect(getDocumentMonogram("\u200Bplan")).toBe("P");
    expect(getDocumentMonogram("\uFEFFplan")).toBe("P");
    expect(getDocumentMonogram("\u200D\u200Bplan")).toBe("P");
    expect(getDocumentMonogram(" \u200B \uFEFFplan")).toBe("P");
  });

  it("одинокий комбинирующий знак в начале пропускается, а не рисуется голым", () => {
    expect(getDocumentMonogram("\u0301abc")).toBe("A");
    expect(getDocumentMonogram("\u0301\u0302abc")).toBe("A");
  });

  it("только невидимое — «U»", () => {
    expect(getDocumentMonogram("\u200D")).toBe("U");
    expect(getDocumentMonogram("\u200B\uFEFF")).toBe("U");
    expect(getDocumentMonogram("\u0301")).toBe("U");
  });

  it("соединитель внутри графемы остаётся: семья из эмодзи и знак с вариантом — целиком", () => {
    const family = "👨\u200D👩\u200D👧";

    expect(getDocumentMonogram(`${family} home`)).toBe(family);
    expect(getDocumentMonogram("❤\uFE0F love")).toBe("❤\uFE0F");
    // «е» с отдельным акцентом — одна графема, акцент не отрывается.
    expect(getDocumentMonogram("e\u0301clair")).toBe("E\u0301");
  });
});
