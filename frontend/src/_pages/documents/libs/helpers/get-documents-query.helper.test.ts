import { DocumentValidationRule } from "@shared/index";
import { describe, expect, it } from "vitest";
import { getDocumentsQuery } from "./get-documents-query.helper";
import { getDocumentsTab } from "./get-documents-tab.helper";

const LONGEST = "a".repeat(DocumentValidationRule.LIST_TEXT_MAX_LENGTH);

describe("getDocumentsQuery", () => {
  it("без параметров — пустое состояние", () => {
    expect(getDocumentsQuery({}, "all")).toEqual({});
  });

  it.each([["today"], ["7d"], ["30d"]])("edited=%s", (edited) => {
    expect(getDocumentsQuery({ edited }, "all")).toEqual({ edited });
  });

  it("title и q — текст после trim, до 200 символов", () => {
    expect(
      getDocumentsQuery({ title: "  plan  ", q: "100% a_b" }, "all"),
    ).toEqual({ title: "plan", q: "100% a_b" });
    expect(getDocumentsQuery({ title: LONGEST }, "archived")).toEqual({
      title: LONGEST,
    });
  });

  it("owner не читается ни на одной вкладке, и на ?tab=shared", () => {
    expect(
      getDocumentsQuery(
        { owner: "ada", title: "plan" },
        getDocumentsTab("shared"),
      ),
    ).toEqual({ title: "plan" });

    for (const tab of ["all", "archived", "trashed"] as const) {
      expect(getDocumentsQuery({ owner: "ada", title: "plan" }, tab)).toEqual({
        title: "plan",
      });
    }
  });

  it.each([
    ["edited-asc"],
    ["created-desc"],
    ["created-asc"],
    ["title-asc"],
    ["title-desc"],
  ])("sort=%s — на любой вкладке", (sort) => {
    for (const tab of ["all", "archived", "trashed"] as const) {
      expect(getDocumentsQuery({ sort }, tab)).toEqual({ sort });
    }
  });

  it("sort=deleted-* — только в Trash, остальные ключи сохраняются", () => {
    expect(getDocumentsQuery({ sort: "deleted-asc" }, "trashed")).toEqual({
      sort: "deleted-asc",
    });

    for (const tab of ["all", "archived"] as const) {
      expect(
        getDocumentsQuery({ sort: "deleted-asc", edited: "7d" }, tab),
      ).toEqual({ edited: "7d" });
    }
  });

  it("sort по умолчанию для вкладки читается как отсутствие", () => {
    expect(getDocumentsQuery({ sort: "edited-desc" }, "all")).toEqual({});
    expect(getDocumentsQuery({ sort: "deleted-desc" }, "trashed")).toEqual({});
    expect(getDocumentsQuery({ sort: "edited-desc" }, "trashed")).toEqual({
      sort: "edited-desc",
    });
  });

  it("неверное, пустое, из пробелов, длиннее 200, с управляющим символом, повтор — отсутствие; остальные ключи сохраняются", () => {
    const valid = {
      q: "draft",
      edited: "today",
      title: "plan",
      sort: "title-asc",
    } as const;

    for (const [key, value] of [
      ["edited", "yesterday"],
      ["edited", "7D"],
      ["edited", ["7d", "7d"]],
      ["title", ""],
      ["title", "   "],
      ["title", `${LONGEST}a`],
      ["title", "a\u0000b"],
      ["title", ["plan", "plan"]],
      ["sort", "newest"],
      ["sort", ["title-asc", "title-asc"]],
    ] as const) {
      const expected: Record<string, string> = { ...valid };

      delete expected[key];

      expect(getDocumentsQuery({ ...valid, [key]: value }, "all")).toEqual(
        expected,
      );
    }

    for (const q of ["", "  ", `${LONGEST}a`, ["a", "b"]]) {
      expect(getDocumentsQuery({ q, title: "plan" }, "all")).toEqual({
        title: "plan",
      });
    }
  });

  it("чужие ключи не читаются", () => {
    expect(
      getDocumentsQuery(
        { tab: "shared", view: "table", page: "2", scope: "trashed" },
        "all",
      ),
    ).toEqual({});
  });

  it("relevance-desc stays only with a q and is the default then, so it is absent; edited-desc stays", () => {
    expect(
      getDocumentsQuery({ q: "plan", sort: "relevance-desc" }, "all"),
    ).toEqual({ q: "plan" });
    expect(
      getDocumentsQuery({ q: "plan", sort: "edited-desc" }, "all"),
    ).toEqual({ q: "plan", sort: "edited-desc" });
    expect(getDocumentsQuery({ sort: "relevance-desc" }, "all")).toEqual({});
    expect(
      getDocumentsQuery({ q: "  ", sort: "relevance-desc" }, "all"),
    ).toEqual({});
    expect(
      getDocumentsQuery({ q: "plan", sort: "deleted-desc" }, "trashed"),
    ).toEqual({ q: "plan", sort: "deleted-desc" });
  });
});
