import { describe, expect, it } from "vitest";
import { getDocumentsTab } from "./get-documents-tab.helper";

describe("getDocumentsTab", () => {
  it("shared — All documents: вкладки Shared with me больше нет", () => {
    expect(getDocumentsTab("shared")).toBe("owned");
  });

  it("archived и trashed — архив и корзина", () => {
    expect(getDocumentsTab("archived")).toBe("archived");
    expect(getDocumentsTab("trashed")).toBe("trashed");
  });

  it("без параметра, неизвестное значение и повтор — свои документы", () => {
    expect(getDocumentsTab(undefined)).toBe("owned");
    expect(getDocumentsTab("owned")).toBe("owned");
    expect(getDocumentsTab("SHARED")).toBe("owned");
    expect(getDocumentsTab("")).toBe("owned");
    expect(getDocumentsTab(["shared", "shared"])).toBe("owned");
    expect(getDocumentsTab("archive")).toBe("owned");
    expect(getDocumentsTab("trash")).toBe("owned");
    expect(getDocumentsTab("Trashed")).toBe("owned");
    expect(getDocumentsTab(["archived"])).toBe("owned");
    expect(getDocumentsTab(["trashed", "trashed"])).toBe("owned");
    expect(getDocumentsTab("constructor")).toBe("owned");
  });
});
