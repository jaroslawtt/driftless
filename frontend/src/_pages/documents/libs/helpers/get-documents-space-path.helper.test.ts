import { describe, expect, it } from "vitest";
import { removeDocumentsFilters } from "./documents-query-filters.helper";
import { hasDocumentsFilters } from "./documents-query-filters.helper";
import { getDocumentsPath } from "./get-documents-path.helper";
import { getDocumentsPlace } from "./get-documents-place.helper";
import { getDocumentsQuery } from "./get-documents-query.helper";
import { getDocumentsSearchParameters } from "./get-documents-search-parameters.helper";
import { isRecentStripShown } from "./is-recent-strip-shown.helper";

const SPACE = "11111111-1111-4111-8111-111111111111";
const FOLDER = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-11-15T00:00:00.000Z";

const SPACES = [
  {
    id: SPACE,
    name: "Plans",
    createdAt: NOW,
    updatedAt: NOW,
    access: "owner" as const,
    owner: { fullName: "Ada Lovelace" },
    folders: [{ id: FOLDER, name: "Q4", createdAt: NOW, updatedAt: NOW }],
  },
];

describe("место в адресе (ADR-0020, spaces/04)", () => {
  it("getDocumentsPath: space и folder стоят после tab и view, до q", () => {
    expect(
      getDocumentsPath({
        tab: "all",
        view: "table",
        query: {
          space: SPACE,
          folder: FOLDER,
          q: "plan",
          edited: "7d",
          title: "x",
          sort: "title-asc",
        },
        page: 2,
      }),
    ).toBe(
      `/?view=table&space=${SPACE}&folder=${FOLDER}&q=plan&edited=7d&title=x&sort=title-asc&page=2`,
    );
  });

  it("место только на «All documents»: ссылка вкладки без query его сбрасывает, другая вкладка его не пишет", () => {
    expect(getDocumentsPath({ tab: "all" })).toBe("/");
    expect(getDocumentsPath({ tab: "archived", query: { space: SPACE } })).toBe(
      "/?tab=archived",
    );
  });

  it("getDocumentsQuery: space и folder читаются, folder без space и не-UUID — нет", () => {
    expect(
      getDocumentsQuery({ space: SPACE, folder: FOLDER, q: "a" }, "all"),
    ).toEqual({ space: SPACE, folder: FOLDER, q: "a" });
    expect(getDocumentsQuery({ folder: FOLDER }, "all")).toEqual({});
    expect(getDocumentsQuery({ space: "nope", folder: FOLDER }, "all")).toEqual(
      {},
    );
    expect(getDocumentsQuery({ space: SPACE, folder: "nope" }, "all")).toEqual({
      space: SPACE,
    });
    expect(getDocumentsQuery({ space: [SPACE, SPACE] }, "all")).toEqual({});
  });

  it("getDocumentsQuery: на Archive и Trash места нет", () => {
    expect(getDocumentsQuery({ space: SPACE }, "archived")).toEqual({});
    expect(getDocumentsQuery({ space: SPACE }, "trashed")).toEqual({});
  });

  it("место не фильтр: hasDocumentsFilters его не считает, «Clear filters» его оставляет", () => {
    expect(hasDocumentsFilters({ space: SPACE, folder: FOLDER })).toBe(false);
    expect(
      hasDocumentsFilters({ space: SPACE, folder: FOLDER, title: "a" }),
    ).toBe(true);
    expect(
      removeDocumentsFilters({
        space: SPACE,
        folder: FOLDER,
        q: "a",
        edited: "today",
        sort: "title-asc",
      }),
    ).toEqual({ space: SPACE, folder: FOLDER, sort: "title-asc" });
  });

  it("поиск из сайдбара хранит место: space и folder до q", () => {
    expect(
      getDocumentsSearchParameters({
        tab: "all",
        view: "table",
        query: { space: SPACE, folder: FOLDER, q: "old", edited: "7d" },
      }),
    ).toEqual([
      { name: "view", value: "table" },
      { name: "space", value: SPACE },
      { name: "folder", value: FOLDER },
      { name: "q", value: "old" },
      { name: "edited", value: "7d" },
    ]);
  });

  it("полоса Recent не показывается внутри места", () => {
    expect(isRecentStripShown({ tab: "all", query: {}, total: 20 })).toBe(true);
    expect(
      isRecentStripShown({ tab: "all", query: { space: SPACE }, total: 20 }),
    ).toBe(false);
  });

  describe("getDocumentsPlace", () => {
    it("находит пространство и папку среди своих", () => {
      const { place, query, isStale } = getDocumentsPlace(
        { space: SPACE, folder: FOLDER },
        SPACES,
      );

      expect(place?.space.name).toBe("Plans");
      expect(place?.folder?.name).toBe("Q4");
      expect(query).toEqual({ space: SPACE, folder: FOLDER });
      expect(isStale).toBe(false);
    });

    it("чужое или удалённое пространство: место снято, адрес устарел", () => {
      const { place, query, isStale } = getDocumentsPlace(
        { space: FOLDER, folder: SPACE, q: "a" },
        SPACES,
      );

      expect(place).toBeNull();
      expect(query).toEqual({ q: "a" });
      expect(isStale).toBe(true);
    });

    it("папка не этого пространства: остаётся пространство", () => {
      const { place, query, isStale } = getDocumentsPlace(
        { space: SPACE, folder: SPACE },
        SPACES,
      );

      expect(place?.folder).toBeNull();
      expect(query).toEqual({ space: SPACE });
      expect(isStale).toBe(true);
    });

    it("без места ничего не меняется", () => {
      expect(getDocumentsPlace({ q: "a" }, SPACES)).toEqual({
        place: null,
        query: { q: "a" },
        isStale: false,
      });
    });
  });
});
