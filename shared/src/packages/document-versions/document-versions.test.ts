import { describe, expect, it } from "vitest";
import {
  documentVersionCreateValidationSchema,
  documentVersionDeleteValidationSchema,
  documentVersionListQueryValidationSchema,
} from "./document-versions";

describe("document history contracts", () => {
  it("counts Unicode code points after trimming names", () => {
    expect(
      documentVersionCreateValidationSchema.parse({ name: "  📄  " }),
    ).toEqual({ name: "📄" });
    expect(
      documentVersionCreateValidationSchema.safeParse({
        name: "📄".repeat(120),
      }).success,
    ).toBe(true);
    for (const name of [" ", "📄".repeat(121), "bad\u0000name", "\ud800"]) {
      expect(
        documentVersionCreateValidationSchema.safeParse({ name }).success,
      ).toBe(false);
    }
  });

  it("bounds pages and requires an explicit deletion confirmation", () => {
    expect(documentVersionListQueryValidationSchema.parse({})).toEqual({
      pageSize: 20,
    });
    for (const query of [
      { pageSize: 51 },
      { before: "0" },
      { before: "1.2" },
    ]) {
      expect(
        documentVersionListQueryValidationSchema.safeParse(query).success,
      ).toBe(false);
    }
    expect(
      documentVersionDeleteValidationSchema.safeParse({ confirm: false })
        .success,
    ).toBe(false);
    expect(
      documentVersionDeleteValidationSchema.parse({ confirm: true }),
    ).toEqual({ confirm: true });
  });
});
