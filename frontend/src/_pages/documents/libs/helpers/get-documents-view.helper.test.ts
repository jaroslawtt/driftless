import { describe, expect, it } from "vitest";
import { getDocumentsView } from "./get-documents-view.helper";

describe("getDocumentsView", () => {
  it("без параметра — карточки", () => {
    expect(getDocumentsView(undefined)).toBe("cards");
  });

  it("известные значения проходят как есть", () => {
    expect(getDocumentsView("cards")).toBe("cards");
    expect(getDocumentsView("table")).toBe("table");
  });

  it("неизвестное значение и повтор параметра — карточки", () => {
    expect(getDocumentsView("grid")).toBe("cards");
    expect(getDocumentsView("TABLE")).toBe("cards");
    expect(getDocumentsView(["table", "cards"])).toBe("cards");
  });
});
