import { describe, expect, it } from "vitest";
import { getDocumentsExportUrl } from "./get-documents-export-url.helper";

const ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const OTHER = "1b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

describe("getDocumentsExportUrl", () => {
  it("writes the account scope with the format only", () => {
    expect(getDocumentsExportUrl({ scope: "account", format: "html" })).toBe(
      "/api/documents/export?scope=account&format=html",
    );
  });

  it("adds the ids of a selection, joined by commas", () => {
    expect(
      getDocumentsExportUrl({
        scope: "selection",
        format: "markdown",
        ids: [ID, OTHER],
      }),
    ).toBe(
      `/api/documents/export?scope=selection&format=markdown&ids=${encodeURIComponent(`${ID},${OTHER}`)}`,
    );
  });

  it("adds the space of a space scope and the preflight mark last", () => {
    expect(
      getDocumentsExportUrl({
        scope: "space",
        format: "markdown",
        spaceId: ID,
        isPreflight: true,
      }),
    ).toBe(
      `/api/documents/export?scope=space&format=markdown&space=${ID}&preflight=1`,
    );
  });

  it("leaves out the ids and the space of another scope", () => {
    expect(
      getDocumentsExportUrl({
        scope: "account",
        format: "markdown",
        ids: [ID],
        spaceId: ID,
      }),
    ).toBe("/api/documents/export?scope=account&format=markdown");
  });
});
