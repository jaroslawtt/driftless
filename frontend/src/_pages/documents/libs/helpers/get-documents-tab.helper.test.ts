import { describe, expect, it } from "vitest";
import { getDocumentsTab } from "./get-documents-tab.helper";

describe("getDocumentsTab", () => {
  it("shared — документы, которыми поделились", () => {
    expect(getDocumentsTab("shared")).toBe("shared");
  });

  it("без параметра, неизвестное значение и повтор — свои документы", () => {
    expect(getDocumentsTab(undefined)).toBe("owned");
    expect(getDocumentsTab("owned")).toBe("owned");
    expect(getDocumentsTab("SHARED")).toBe("owned");
    expect(getDocumentsTab("")).toBe("owned");
    expect(getDocumentsTab(["shared", "shared"])).toBe("owned");
  });
});
