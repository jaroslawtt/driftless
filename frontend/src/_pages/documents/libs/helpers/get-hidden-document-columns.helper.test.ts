import { describe, expect, it } from "vitest";
import { getHiddenDocumentColumns } from "./get-hidden-document-columns.helper";

describe("getHiddenDocumentColumns (document-filters/05)", () => {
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
    ["edited,owner", ["owner", "edited"]],
    [
      "owner,versions,created,edited",
      ["owner", "versions", "created", "edited"],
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
