import { describe, expect, it } from "vitest";
import {
  documentListResponseValidationSchema,
  documentSharedListResponseValidationSchema,
} from "./libs/validation-schemas/validation-schemas";

// One list of own and shared documents (ADR-0013, decision 2): every row of
// every list carries its owner and the caller's access.
const row = {
  id: "d1",
  title: "Plan",
  excerpt: "",
  version: 1,
  createdAt: "2026-10-26T10:00:00.000Z",
  updatedAt: "2026-10-26T10:00:00.000Z",
  archivedAt: null,
  trashedAt: null,
  owner: { email: "ada@example.com", fullName: "Ada Lovelace" },
  access: "owner",
};

const page = { total: 1, unfilteredTotal: 1, page: 1, pageSize: 8 };

const parses = (item: unknown): boolean => {
  return documentListResponseValidationSchema.safeParse({
    items: [item],
    ...page,
  }).success;
};

describe("a list row's owner and access", () => {
  it("a row needs both", () => {
    const without = (field: string): unknown => {
      return Object.fromEntries(
        Object.entries(row).filter(([key]) => key !== field),
      );
    };

    expect(parses(row)).toBe(true);
    expect(parses(without("access"))).toBe(false);
    expect(parses(without("owner"))).toBe(false);
    expect(parses({ ...row, owner: { email: "ada@example.com" } })).toBe(false);
  });

  it("access is the owner or a member's role, nothing else", () => {
    for (const access of ["owner", "editor", "viewer"]) {
      expect(parses({ ...row, access })).toBe(true);
    }

    for (const access of ["admin", "", null]) {
      expect(parses({ ...row, access })).toBe(false);
    }
  });

  it("a field it does not know is dropped, not refused", () => {
    const parsed = documentListResponseValidationSchema.parse({
      items: [{ ...row, color: "blue", owner: { ...row.owner, id: "u1" } }],
      ...page,
    });

    expect(parsed.items[0]).toEqual(row);
  });

  it("the shared list's rows carry the owner's full name and a member's role", () => {
    const shared = { ...row, access: "editor" };

    expect(
      documentSharedListResponseValidationSchema.safeParse({
        items: [shared],
        ...page,
      }).success,
    ).toBe(true);
    expect(
      documentSharedListResponseValidationSchema.safeParse({
        items: [{ ...shared, owner: { email: "ada@example.com" } }],
        ...page,
      }).success,
    ).toBe(false);
    expect(
      documentSharedListResponseValidationSchema.safeParse({
        items: [{ ...shared, access: "owner" }],
        ...page,
      }).success,
    ).toBe(false);
  });
});
