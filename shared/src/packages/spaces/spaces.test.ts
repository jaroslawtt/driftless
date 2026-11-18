import { describe, expect, it } from "vitest";
import {
  documentListQueryValidationSchema,
  documentListResponseValidationSchema,
  documentResponseValidationSchema,
} from "../documents/documents";
import {
  documentMoveValidationSchema,
  spaceCreateValidationSchema,
  spaceFolderRenameValidationSchema,
  spaceListValidationSchema,
  spaceRenameValidationSchema,
  SpaceRule,
} from "./spaces";

const ID = "0b6f9f3e-3c55-4c55-9c0a-2f1f3b9a1c01";
const OTHER = "1c7a0a4f-4d66-4d66-8d1b-3a2a4c0b2d02";

describe("space and folder names", () => {
  it("trims and counts code points", () => {
    expect(spaceCreateValidationSchema.parse({ name: "  Work  " })).toEqual({
      name: "Work",
    });
    expect(
      spaceCreateValidationSchema.safeParse({
        name: "😀".repeat(SpaceRule.NAME_MAX_CODE_POINTS),
      }).success,
    ).toBe(true);
    expect(
      spaceCreateValidationSchema.safeParse({
        name: "😀".repeat(SpaceRule.NAME_MAX_CODE_POINTS + 1),
      }).success,
    ).toBe(false);
  });

  it("refuses empty, control, malformed and extra input", () => {
    for (const name of ["", "   ", "a\u0000b", "a\tb", "a\uD800"]) {
      expect(spaceRenameValidationSchema.safeParse({ name }).success).toBe(
        false,
      );
      expect(
        spaceFolderRenameValidationSchema.safeParse({ name }).success,
      ).toBe(false);
    }

    expect(
      spaceCreateValidationSchema.safeParse({ name: "ok", extra: 1 }).success,
    ).toBe(false);
    expect(spaceCreateValidationSchema.safeParse({}).success).toBe(false);
  });
});

describe("document move", () => {
  it("takes ids by the bulk rules, a space and a folder", () => {
    expect(
      documentMoveValidationSchema.parse({
        ids: [ID.toUpperCase()],
        spaceId: OTHER.toUpperCase(),
      }),
    ).toEqual({ ids: [ID], spaceId: OTHER, folderId: null });
    expect(
      documentMoveValidationSchema.parse({
        ids: [ID],
        spaceId: OTHER,
        folderId: ID,
      }).folderId,
    ).toBe(ID);
    expect(
      documentMoveValidationSchema.parse({ ids: [ID], spaceId: null }),
    ).toEqual({ ids: [ID], spaceId: null, folderId: null });
  });

  it("refuses a folder without a space, bad ids and extra keys", () => {
    for (const body of [
      { ids: [ID], spaceId: null, folderId: OTHER },
      { ids: [ID], folderId: OTHER },
      { ids: [ID] },
      { ids: [], spaceId: null },
      { ids: [ID, ID.toUpperCase()], spaceId: null },
      { ids: [ID], spaceId: "nope" },
      { ids: [ID], spaceId: OTHER, folderId: "nope" },
      { ids: [ID], spaceId: null, extra: true },
      {
        ids: Array.from({ length: 51 }, () => crypto.randomUUID()),
        spaceId: null,
      },
    ]) {
      expect(documentMoveValidationSchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("list query place filter", () => {
  it("takes space and folder as UUIDs, a folder only with a space", () => {
    expect(
      documentListQueryValidationSchema.parse({ space: ID.toUpperCase() })
        .space,
    ).toBe(ID);
    expect(
      documentListQueryValidationSchema.parse({ space: ID, folder: OTHER }),
    ).toMatchObject({ space: ID, folder: OTHER });
    expect(documentListQueryValidationSchema.parse({}).space).toBeUndefined();

    for (const query of [
      { folder: OTHER },
      { space: "nope" },
      { space: ID, folder: "nope" },
      { space: "" },
    ]) {
      expect(documentListQueryValidationSchema.safeParse(query).success).toBe(
        false,
      );
    }
  });
});

describe("responses", () => {
  it("a space with folders", () => {
    const now = "2026-11-15T00:00:00.000Z";

    expect(
      spaceListValidationSchema.parse({
        spaces: [
          {
            id: ID,
            name: "Work",
            createdAt: now,
            updatedAt: now,
            access: "owner",
            owner: { fullName: "Ada Lovelace" },
            folders: [
              { id: OTHER, name: "Plans", createdAt: now, updatedAt: now },
            ],
          },
        ],
      }).spaces,
    ).toHaveLength(1);
  });

  it("the place is null, a missing key reads as null, or a space with a folder or null", () => {
    const now = "2026-11-15T00:00:00.000Z";
    const summary = {
      id: ID,
      title: "t",
      excerpt: "",
      version: 1,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      trashedAt: null,
      owner: {
        id: "u1",
        email: "a@example.com",
        fullName: "A",
        avatarVersion: null,
      },
      access: "owner",
      snippet: null,
    };
    const parse = (space: unknown): boolean =>
      documentListResponseValidationSchema.safeParse({
        items: [{ ...summary, space }],
        total: 1,
        unfilteredTotal: 1,
        page: 1,
        pageSize: 8,
      }).success;

    expect(parse(null)).toBe(true);
    expect(parse({ id: ID, name: "Work", folder: null })).toBe(true);
    expect(
      parse({ id: ID, name: "Work", folder: { id: OTHER, name: "Plans" } }),
    ).toBe(true);
    expect(parse(undefined)).toBe(true);
    expect(parse({ id: ID, name: "Work" })).toBe(false);
    expect(
      documentResponseValidationSchema.parse({
        id: ID,
        title: "t",
        content: { type: "doc", content: [{ type: "paragraph" }] },
        version: 1,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        trashedAt: null,
        access: "owner",
      }).space,
    ).toBeNull();
  });
});
