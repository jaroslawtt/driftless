import { describe, expect, it } from "vitest";
import { DOCUMENT_TRASH_RETENTION_DAYS } from "./libs/constants/constants";
import { DocumentListScope, DocumentValidationRule } from "./libs/enums/enums";
import {
  documentBulkValidationSchema,
  documentListQueryValidationSchema,
  documentListResponseValidationSchema,
  documentResponseValidationSchema,
} from "./libs/validation-schemas/validation-schemas";

// Archive and Trash (ADR-0011): the body of the four bulk routes, the two
// timestamps in every document answer and the list scopes.
const uuid = (): string => crypto.randomUUID();

const ID = "0b9f4a4e-4d0b-4b8e-9c4e-2f0c1d2e3f4a";

const summary = {
  id: "d1",
  title: "Plan",
  excerpt: "",
  version: 1,
  createdAt: "2026-10-19T10:00:00.000Z",
  updatedAt: "2026-10-19T10:00:00.000Z",
  archivedAt: null,
  trashedAt: null,
  owner: {
    id: "u1",
    email: "a@b.c",
    fullName: "Ada Lovelace",
    avatarVersion: null,
  },
  access: "owner",
  snippet: null,
};

describe("documentBulkValidationSchema", () => {
  it("accepts 1 to 50 distinct UUIDs and lowercases them", () => {
    expect(
      documentBulkValidationSchema.parse({ ids: [ID.toUpperCase()] }),
    ).toEqual({ ids: [ID] });
    expect(
      documentBulkValidationSchema.safeParse({
        ids: Array.from({ length: DocumentValidationRule.BULK_IDS_MAX }, uuid),
      }).success,
    ).toBe(true);
  });

  it.each([
    ["no ids", { ids: [] }],
    ["51 ids", { ids: Array.from({ length: 51 }, uuid) }],
    ["a repeated id", { ids: [ID, ID] }],
    ["the same id in two cases", { ids: [ID, ID.toUpperCase()] }],
    ["an id that is not a UUID", { ids: ["not-a-uuid"] }],
    ["a number", { ids: [1] }],
    ["an extra key", { ids: [ID], force: true }],
    ["no body", null],
  ])("refuses %s", (_, body) => {
    expect(documentBulkValidationSchema.safeParse(body).success).toBe(false);
  });
});

describe("archivedAt and trashedAt in document answers", () => {
  it("a list item carries both, ISO or null", () => {
    const page = { total: 1, unfilteredTotal: 1, page: 1, pageSize: 8 };
    const withoutArchivedAt = Object.fromEntries(
      Object.entries(summary).filter(([key]) => key !== "archivedAt"),
    );

    expect(
      documentListResponseValidationSchema.safeParse({
        items: [{ ...summary, trashedAt: "2026-10-19T11:00:00.000Z" }],
        ...page,
      }).success,
    ).toBe(true);
    expect(
      documentListResponseValidationSchema.safeParse({
        items: [{ ...summary, access: "editor" }],
        ...page,
      }).success,
    ).toBe(true);
    expect(
      documentListResponseValidationSchema.safeParse({
        items: [withoutArchivedAt],
        ...page,
      }).success,
    ).toBe(false);
    expect(
      documentListResponseValidationSchema.safeParse({
        items: [{ ...summary, trashedAt: "yesterday" }],
        ...page,
      }).success,
    ).toBe(false);
  });

  it("a document answer carries both", () => {
    const document = {
      id: "d1",
      title: "Plan",
      content: { type: "doc", content: [{ type: "paragraph" }] },
      version: 1,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt,
      access: "owner",
    };

    expect(
      documentResponseValidationSchema.safeParse({
        ...document,
        archivedAt: "2026-10-19T11:00:00.000Z",
        trashedAt: null,
      }).success,
    ).toBe(true);
    expect(documentResponseValidationSchema.safeParse(document).success).toBe(
      false,
    );
  });
});

describe("list scopes and the retention", () => {
  it("GET /documents takes the three scopes and nothing else", () => {
    expect(Object.values(DocumentListScope)).toEqual([
      "all",
      "archived",
      "trashed",
    ]);

    for (const scope of Object.values(DocumentListScope)) {
      expect(documentListQueryValidationSchema.parse({ scope }).scope).toBe(
        scope,
      );
    }

    // `shared` and `owned` are gone (ADR-0013, decisions 6 and 8): the
    // shared documents are in the default list, now named `all`.
    for (const scope of ["other", "shared", "owned"]) {
      expect(
        documentListQueryValidationSchema.safeParse({ scope }).success,
      ).toBe(false);
    }
  });

  it("a document stays in Trash for 30 days", () => {
    expect(DOCUMENT_TRASH_RETENTION_DAYS).toBe(30);
  });
});
