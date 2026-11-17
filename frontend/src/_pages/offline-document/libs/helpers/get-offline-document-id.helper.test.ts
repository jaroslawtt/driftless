import { describe, expect, it } from "vitest";
import { getOfflineDocumentId } from "./get-offline-document-id.helper";

const ID = "22222222-2222-4222-8222-222222222222";

describe("getOfflineDocumentId", () => {
  it("reads the id of a document address", () => {
    expect(getOfflineDocumentId(`/documents/${ID}`)).toBe(ID);
    expect(getOfflineDocumentId(`/documents/${ID}/`)).toBe(ID);
    expect(getOfflineDocumentId(`/documents/${ID.toUpperCase()}`)).toBe(ID);
  });

  it("is null for every other address", () => {
    expect(getOfflineDocumentId("/")).toBeNull();
    expect(getOfflineDocumentId("/documents/new")).toBeNull();
    expect(getOfflineDocumentId("/documents/not-an-id")).toBeNull();
    expect(getOfflineDocumentId(`/documents/${ID}/extra`)).toBeNull();
    expect(getOfflineDocumentId("/offline-shell")).toBeNull();
  });
});
