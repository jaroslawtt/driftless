import { describe, expect, it } from "vitest";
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

  it("регистр не зависит от языка страницы: ß даёт SS целиком, i — I", () => {
    expect(getDocumentMonogram("ßeta")).toBe("SS");
    expect(getDocumentMonogram("iris")).toBe("I");
  });

  it("пробелы в начале пропускаются; пустое название — «U»", () => {
    expect(getDocumentMonogram("  plan")).toBe("P");
    expect(getDocumentMonogram("")).toBe("U");
    expect(getDocumentMonogram("   ")).toBe("U");
  });
});
