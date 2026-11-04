import { describe, expect, it } from "vitest";
import { getHiddenDocumentColumns } from "./get-hidden-document-columns.helper";

describe("getHiddenDocumentColumns (document-filters/05)", () => {
  // Cookie, записанные до колонки Access, читаются как раньше: «Access»
  // в них нет, значит она видна (ADR-0015, решение 5).
  it.each([
    ["versions,created", ["versions", "created"]],
    [
      "owner,versions,created,edited",
      ["owner", "versions", "created", "edited"],
    ],
    ["owner", ["owner"]],
  ])("старая cookie %j — те же скрытые, Access видна", (value, columns) => {
    const hidden = getHiddenDocumentColumns(value);

    expect(hidden).toEqual(columns);
    expect(hidden).not.toContain("access");
  });

  it("нет cookie — по умолчанию скрыта только Created", () => {
    expect(getHiddenDocumentColumns(undefined)).toEqual(["created"]);
  });

  it("пустая строка — ничего не скрыто", () => {
    expect(getHiddenDocumentColumns("")).toEqual([]);
  });

  it.each([
    ["created", ["created"]],
    ["versions", ["versions"]],
    ["created,versions", ["versions", "created"]],
    ["versions,created", ["versions", "created"]],
    ["owner", ["owner"]],
    // Колонка Access (ADR-0015, решение 5): новое имя, после owner.
    ["access", ["access"]],
    ["owner,access", ["owner", "access"]],
    ["access,owner", ["owner", "access"]],
    ["versions,access", ["access", "versions"]],
    ["edited,owner", ["owner", "edited"]],
    [
      "owner,access,versions,created,edited",
      ["owner", "access", "versions", "created", "edited"],
    ],
  ])("%j — %j, в порядке колонок", (value, columns) => {
    expect(getHiddenDocumentColumns(value)).toEqual(columns);
  });

  it.each([
    // Неизвестное имя рядом с верным — весь список по умолчанию, не частично.
    "created,name",
    "name",
    "actions",
    "selection",
    "Created",
    // Повтор.
    "versions,versions",
    // Пробелы.
    " created",
    "created, versions",
    "created ",
    // Мусор.
    ",",
    "created,",
    ",created",
    "created,,versions",
    "true",
    "%",
    "created;versions",
    // Имя колонки до «Owner» (ADR-0013, решение 4): теперь неизвестное, и
    // весь выбор — по умолчанию.
    "shared-by",
    "shared-by,versions",
  ])("%j — по умолчанию", (value) => {
    expect(getHiddenDocumentColumns(value)).toEqual(["created"]);
  });
});
