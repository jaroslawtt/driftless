import { describe, expect, it } from "vitest";
import { getDocumentPath } from "./get-document-path.helper";

describe("getDocumentPath", () => {
  it("подставляет id в маршрут документа", () => {
    expect(getDocumentPath("weekly-plan")).toBe("/documents/weekly-plan");
  });

  it("кодирует id, чтобы он остался одним сегментом пути", () => {
    expect(getDocumentPath("a/b c")).toBe("/documents/a%2Fb%20c");
  });
});
