import { describe, expect, it } from "vitest";
import { getNewDocumentPath } from "./get-new-document-path.helper";

describe("getNewDocumentPath", () => {
  it.each([
    [
      "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
      "/documents/new?draft=3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
    ],
    // Id кодируется: он всегда остаётся одним значением параметра.
    ["a&b=c", "/documents/new?draft=a%26b%3Dc"],
  ])("%s → %s", (draftId, expected) => {
    expect(getNewDocumentPath(draftId)).toBe(expected);
  });
});
