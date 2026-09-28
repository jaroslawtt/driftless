import { describe, expect, it } from "vitest";
import { getDocumentsPath } from "./get-documents-path.helper";

describe("getDocumentsPath", () => {
  it("свои документы: значения по умолчанию не пишутся", () => {
    expect(getDocumentsPath({ tab: "owned" })).toBe("/");
    expect(getDocumentsPath({ tab: "owned", view: "cards" })).toBe(
      "/?view=cards",
    );
    expect(getDocumentsPath({ tab: "owned", view: "table", page: 1 })).toBe(
      "/?view=table",
    );
    expect(getDocumentsPath({ tab: "owned", view: "table", page: 2 })).toBe(
      "/?view=table&page=2",
    );
  });

  it("shared: tab первым, затем view и page", () => {
    expect(getDocumentsPath({ tab: "shared" })).toBe("/?tab=shared");
    expect(getDocumentsPath({ tab: "shared", view: "cards" })).toBe(
      "/?tab=shared&view=cards",
    );
    expect(getDocumentsPath({ tab: "shared", view: "table", page: 3 })).toBe(
      "/?tab=shared&view=table&page=3",
    );
  });
});
