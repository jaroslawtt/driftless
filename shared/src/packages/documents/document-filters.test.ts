import { describe, expect, it } from "vitest";
import {
  DocumentEditedWithin,
  DocumentListScope,
  DocumentListSort,
} from "./libs/enums/enums";
import { getDefaultDocumentListSort } from "./libs/helpers/helpers";
import {
  documentListQueryValidationSchema,
  documentListResponseValidationSchema,
  documentSharedListResponseValidationSchema,
} from "./libs/validation-schemas/validation-schemas";

// Filters, sort and search of GET /documents (ADR-0012, decisions 1–4).
const parse = (
  query: Record<string, string>,
): ReturnType<typeof documentListQueryValidationSchema.safeParse> => {
  return documentListQueryValidationSchema.safeParse(query);
};

describe("documentListQueryValidationSchema: filters and sort", () => {
  it("takes each edited period and nothing else", () => {
    expect(Object.values(DocumentEditedWithin)).toEqual(["today", "7d", "30d"]);

    for (const edited of Object.values(DocumentEditedWithin)) {
      expect(parse({ edited }).data?.edited).toBe(edited);
    }

    for (const edited of ["", "1d", "TODAY", "any"]) {
      expect(parse({ edited }).success).toBe(false);
    }
  });

  it("takes each sort on Trash, all but deleted-* elsewhere", () => {
    expect(Object.values(DocumentListSort)).toEqual([
      "edited-desc",
      "edited-asc",
      "created-desc",
      "created-asc",
      "title-asc",
      "title-desc",
      "deleted-desc",
      "deleted-asc",
    ]);

    for (const sort of Object.values(DocumentListSort)) {
      expect(parse({ scope: "trashed", sort }).data?.sort).toBe(sort);
    }

    for (const sort of ["edited-desc", "created-asc", "title-desc"]) {
      expect(parse({ sort }).data?.sort).toBe(sort);
      expect(parse({ scope: "shared", sort }).success).toBe(true);
    }

    for (const scope of [undefined, "owned", "shared", "archived"]) {
      for (const sort of ["deleted-desc", "deleted-asc"]) {
        expect(
          parse(scope === undefined ? { sort } : { scope, sort }).success,
        ).toBe(false);
      }
    }

    for (const sort of ["", "edited", "title-up", "Edited-desc"]) {
      expect(parse({ sort }).success).toBe(false);
    }
  });

  it.each(["title", "q", "owner"] as const)(
    "%s: trimmed, 1 to 200 characters, no control characters",
    (key) => {
      const scoped = (value: string): Record<string, string> => {
        return key === "owner"
          ? { scope: "shared", [key]: value }
          : { [key]: value };
      };

      expect(parse(scoped("  Plan  ")).data?.[key]).toBe("Plan");
      expect(parse(scoped("a".repeat(200))).data?.[key]).toBe("a".repeat(200));
      expect(parse(scoped(` ${"a".repeat(200)} `)).data?.[key]).toBe(
        "a".repeat(200),
      );
      // Code points, not UTF-16 units: an emoji is one character of two.
      expect(parse(scoped("😀".repeat(200))).data?.[key]).toBe(
        "😀".repeat(200),
      );
      expect(parse(scoped("😀".repeat(201))).success).toBe(false);

      for (const value of [
        "",
        "   ",
        "a".repeat(201),
        "a\u0000b",
        "a\u001fb",
        "a\u007fb",
        // At an end, where trim would drop it.
        "plan\n",
        "\tplan",
      ]) {
        expect(parse(scoped(value)).success).toBe(false);
      }
    },
  );

  it("owner only with scope=shared", () => {
    expect(parse({ scope: "shared", owner: "ada" }).success).toBe(true);

    for (const scope of [undefined, "owned", "archived", "trashed"]) {
      expect(
        parse(scope === undefined ? { owner: "ada" } : { scope, owner: "ada" })
          .success,
      ).toBe(false);
    }
  });

  it("a query without the new keys reads as before", () => {
    expect(parse({}).data).toEqual({ page: 1, pageSize: 8 });
    expect(
      parse({ title: "plan", q: "draft", edited: "7d", sort: "title-asc" })
        .data,
    ).toEqual({
      page: 1,
      pageSize: 8,
      title: "plan",
      q: "draft",
      edited: "7d",
      sort: "title-asc",
    });
  });

  it("the keys the controller checks for repeats include the new ones", () => {
    expect(documentListQueryValidationSchema.keyof().options).toEqual(
      expect.arrayContaining(["edited", "title", "owner", "q", "sort"]),
    );
  });
});

describe("getDefaultDocumentListSort", () => {
  it("is deleted-desc on Trash and edited-desc elsewhere", () => {
    expect(getDefaultDocumentListSort(DocumentListScope.TRASHED)).toBe(
      "deleted-desc",
    );

    for (const scope of [
      undefined,
      DocumentListScope.OWNED,
      DocumentListScope.SHARED,
      DocumentListScope.ARCHIVED,
    ]) {
      expect(getDefaultDocumentListSort(scope)).toBe("edited-desc");
    }
  });
});

describe("unfilteredTotal in list answers", () => {
  it("both lists require a whole number of 0 or more", () => {
    const page = { items: [], total: 0, page: 1, pageSize: 8 };

    for (const schema of [
      documentListResponseValidationSchema,
      documentSharedListResponseValidationSchema,
    ]) {
      expect(schema.safeParse({ ...page, unfilteredTotal: 3 }).success).toBe(
        true,
      );
      expect(schema.safeParse(page).success).toBe(false);
      expect(schema.safeParse({ ...page, unfilteredTotal: -1 }).success).toBe(
        false,
      );
      expect(schema.safeParse({ ...page, unfilteredTotal: 1.5 }).success).toBe(
        false,
      );
    }
  });
});
