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

  it("порядок ключей: tab, view, q, edited, title, owner, sort, page", () => {
    expect(
      getDocumentsPath({
        tab: "shared",
        view: "table",
        page: 2,
        query: {
          sort: "title-asc",
          owner: "ada",
          title: "plan",
          edited: "7d",
          q: "draft",
        },
      }),
    ).toBe(
      "/?tab=shared&view=table&q=draft&edited=7d&title=plan&owner=ada&sort=title-asc&page=2",
    );
  });

  it("значения по умолчанию не пишутся: пустой и пробельный текст, sort вкладки", () => {
    expect(
      getDocumentsPath({
        tab: "owned",
        query: { title: "   ", q: "", sort: "edited-desc" },
      }),
    ).toBe("/");
    expect(
      getDocumentsPath({ tab: "trashed", query: { sort: "deleted-desc" } }),
    ).toBe("/?tab=trashed");
    expect(getDocumentsPath({ tab: "owned", query: {} })).toBe("/");
  });

  it("sort по умолчанию зависит от вкладки", () => {
    expect(
      getDocumentsPath({ tab: "trashed", query: { sort: "edited-desc" } }),
    ).toBe("/?tab=trashed&sort=edited-desc");
    expect(
      getDocumentsPath({ tab: "owned", query: { sort: "created-desc" } }),
    ).toBe("/?sort=created-desc");
  });

  it("текст в адресе — после trim и закодирован (&, #, пробел, %)", () => {
    const path = getDocumentsPath({
      tab: "owned",
      query: { title: "  a&b #1 100%  " },
    });

    expect(path).toBe("/?title=a%26b+%231+100%25");
    expect(new URL(path, "http://localhost").searchParams.get("title")).toBe(
      "a&b #1 100%",
    );
  });
});
