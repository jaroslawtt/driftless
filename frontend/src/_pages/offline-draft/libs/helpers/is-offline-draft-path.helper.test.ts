import { describe, expect, it } from "vitest";
import { isOfflineDraftPath } from "./is-offline-draft-path.helper";

describe("isOfflineDraftPath", () => {
  it("accepts the new document's address with or without a slash", () => {
    expect(isOfflineDraftPath("/documents/new")).toBe(true);
    expect(isOfflineDraftPath("/documents/new/")).toBe(true);
  });

  it("refuses every other address", () => {
    expect(isOfflineDraftPath("/")).toBe(false);
    expect(isOfflineDraftPath("/documents")).toBe(false);
    expect(
      isOfflineDraftPath("/documents/0b0c0d0e-0000-4000-8000-000000000001"),
    ).toBe(false);
    expect(isOfflineDraftPath("/documents/newer")).toBe(false);
  });
});
