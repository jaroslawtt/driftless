import { describe, expect, it } from "vitest";
import { getNewDocumentPath } from "./get-new-document-path.helper";

const DRAFT_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const SPACE_ID = "11111111-1111-4111-8111-111111111111";
const FOLDER_ID = "21111111-1111-4111-8111-111111111111";

describe("getNewDocumentPath", () => {
  it.each([
    [DRAFT_ID, `/documents/new?draft=${DRAFT_ID}`],
    // Id кодируется: он всегда остаётся одним значением параметра.
    ["a&b=c", "/documents/new?draft=a%26b%3Dc"],
  ])("%s → %s", (draftId, expected) => {
    expect(getNewDocumentPath(draftId)).toBe(expected);
  });

  // Новый документ из пространства или папки (ADR-0020): место едет в
  // адресе черновика до его создания.
  it("с местом — space и folder после draft; корень пространства — без folder", () => {
    expect(
      getNewDocumentPath(DRAFT_ID, { spaceId: SPACE_ID, folderId: FOLDER_ID }),
    ).toBe(
      `/documents/new?draft=${DRAFT_ID}&space=${SPACE_ID}&folder=${FOLDER_ID}`,
    );
    expect(
      getNewDocumentPath(DRAFT_ID, { spaceId: SPACE_ID, folderId: null }),
    ).toBe(`/documents/new?draft=${DRAFT_ID}&space=${SPACE_ID}`);
    expect(getNewDocumentPath(DRAFT_ID, null)).toBe(
      `/documents/new?draft=${DRAFT_ID}`,
    );
  });
});
