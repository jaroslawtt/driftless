import { describe, expect, it } from "vitest";
import { formatUtcDateTime } from "./format-utc-date-time.helper";

describe("formatUtcDateTime", () => {
  it("writes the UTC date and minute", () => {
    expect(formatUtcDateTime("2026-11-22T10:30:15.000Z")).toBe(
      "2026-11-22 10:30 UTC",
    );
  });
});
