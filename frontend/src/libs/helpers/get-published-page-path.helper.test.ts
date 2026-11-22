import { describe, expect, it } from "vitest";
import { getPublishedPagePath } from "./get-published-page-path.helper";

describe("getPublishedPagePath", () => {
  it("builds /p/<token> with only the token", () => {
    expect(getPublishedPagePath("abc_-1")).toBe("/p/abc_-1");
  });

  it("encodes the token so it stays one segment", () => {
    expect(getPublishedPagePath("../x")).toBe("/p/..%2Fx");
  });
});
