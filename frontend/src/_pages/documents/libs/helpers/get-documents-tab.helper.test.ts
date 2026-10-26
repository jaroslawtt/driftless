import { describe, expect, it } from "vitest";
import { getDocumentsTab } from "./get-documents-tab.helper";

describe("getDocumentsTab", () => {
  it("shared — All documents: вкладки Shared with me больше нет", () => {
    expect(getDocumentsTab("shared")).toBe("all");
  });

  // ADR-0013, decision 8: the default list is `all`; `owned`, its old name,
  // is an unknown tab, i.e. the same "All documents".
  it("owned — неизвестная вкладка, то есть All documents", () => {
    expect(getDocumentsTab("owned")).toBe("all");
  });

  it("archived и trashed — архив и корзина", () => {
    expect(getDocumentsTab("archived")).toBe("archived");
    expect(getDocumentsTab("trashed")).toBe("trashed");
  });

  it("без параметра, неизвестное значение и повтор — свои документы", () => {
    expect(getDocumentsTab(undefined)).toBe("all");
    expect(getDocumentsTab("all")).toBe("all");
    expect(getDocumentsTab("ALL")).toBe("all");
    expect(getDocumentsTab("")).toBe("all");
    expect(getDocumentsTab(["shared", "shared"])).toBe("all");
    expect(getDocumentsTab("archive")).toBe("all");
    expect(getDocumentsTab("trash")).toBe("all");
    expect(getDocumentsTab("Trashed")).toBe("all");
    expect(getDocumentsTab(["archived"])).toBe("all");
    expect(getDocumentsTab(["trashed", "trashed"])).toBe("all");
    expect(getDocumentsTab("constructor")).toBe("all");
  });
});
