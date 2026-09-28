import { describe, expect, it } from "vitest";
import { getSharePath } from "./get-share-path.helper";

describe("getSharePath", () => {
  it("подставляет токен в /share/:token", () => {
    expect(getSharePath("abc_-1")).toBe("/share/abc_-1");
  });

  it("кодирует токен: он остаётся одним сегментом пути", () => {
    expect(getSharePath("../documents")).toBe("/share/..%2Fdocuments");
  });
});
