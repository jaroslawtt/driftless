import { describe, expect, it } from "vitest";
import { getImportReport } from "./get-import-report.helper";

const none = {
  filesNotImported: 0,
  headingsLeveled: 0,
  htmlFragmentsDropped: 0,
  imagesNotImported: 0,
  unknownBlocks: 0,
  unsupportedLinks: 0,
  webImagesAsLinks: 0,
};

describe("getImportReport", () => {
  it("agrees the verb with a single web image and a single block", () => {
    expect(
      getImportReport({ ...none, unknownBlocks: 1, webImagesAsLinks: 1 }).lines,
    ).toEqual([
      "1 web image became a link",
      "1 unsupported block became a paragraph",
    ]);
  });

  it("uses the plural for several", () => {
    expect(
      getImportReport({ ...none, unknownBlocks: 2, webImagesAsLinks: 3 }).lines,
    ).toEqual([
      "3 web images became links",
      "2 unsupported blocks became paragraphs",
    ]);
  });
});
