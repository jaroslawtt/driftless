import { describe, expect, test } from "bun:test";
import { RestoreTokenStore } from "./restore-token-store";
import { token } from "~/libs/packages/token/token";

const binding = {
  acceptedChanges: 3,
  documentId: "document",
  generation: "generation",
  instanceId: "room",
  rowVersion: 7,
  userId: "user",
};

describe("RestoreTokenStore", () => {
  test("a token finds its binding until consumed and is opaque", () => {
    const store = new RestoreTokenStore({ lifetime: 1000, token });
    const { token: value } = store.issue(binding);

    expect(store.find(value)).toEqual(binding);
    expect(store.find(value)).toEqual(binding);
    expect(store.find("unknown")).toBeNull();
    expect(value).not.toContain("document");
    store.consume(value);
    expect(store.find(value)).toBeNull();
  });

  test("a token expires after its lifetime", () => {
    let now = 1000;
    const store = new RestoreTokenStore({
      lifetime: 1000,
      now: () => now,
      token,
    });
    const { expiresAt, token: value } = store.issue(binding);

    expect(expiresAt).toEqual(new Date(2000));
    now = 1999;
    expect(store.find(value)).toEqual(binding);
    now = 2000;
    expect(store.find(value)).toBeNull();
  });

  test("a user's oldest token for a document goes past the limit; others keep theirs", () => {
    const store = new RestoreTokenStore({
      lifetime: 1000,
      maxPerUserDocument: 2,
      token,
    });
    const first = store.issue(binding);
    const other = store.issue({ ...binding, documentId: "other" });
    const second = store.issue(binding);
    const third = store.issue(binding);

    expect(store.find(first.token)).toBeNull();
    expect(store.find(second.token)).toEqual(binding);
    expect(store.find(third.token)).toEqual(binding);
    expect(store.find(other.token)).not.toBeNull();
  });
});
