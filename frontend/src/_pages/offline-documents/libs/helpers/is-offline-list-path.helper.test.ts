import { describe, expect, it } from "vitest";
import { isOfflineListPath } from "./is-offline-list-path.helper";

describe("isOfflineListPath", () => {
  it("accepts only the Documents screen's path", () => {
    expect(isOfflineListPath("/")).toBe(true);
    expect(isOfflineListPath("/documents/new")).toBe(false);
    expect(isOfflineListPath("/offline-shell")).toBe(false);
    expect(isOfflineListPath("")).toBe(false);
  });
});
