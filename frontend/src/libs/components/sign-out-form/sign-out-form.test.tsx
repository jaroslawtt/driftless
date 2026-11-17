import { getDocumentSchemaVersion } from "@shared/index";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutForm } from "./sign-out-form";
import {
  readOfflineSnapshot,
  saveOfflineSnapshot,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

// Sign out erases the user's offline snapshots (ADR-0023, decision 3).

const USER_ID = "user-id";

const snapshot = (userId: string, documentId: string) =>
  ({
    userId,
    documentId,
    state: new Uint8Array(10),
    title: "Plan",
    excerpt: "",
    owner: null,
    access: "owner",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    archivedAt: null,
    trashedAt: null,
    space: null,
    generation: null,
    knownClientIds: [],
    schemaVersion: getDocumentSchemaVersion(),
    isOpening: true,
  }) as const;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
});

describe("SignOutForm", () => {
  it("erases the user's offline snapshots, not another user's, then signs out", async () => {
    await saveOfflineSnapshot(snapshot(USER_ID, "d1"));
    await saveOfflineSnapshot(snapshot("another-user", "d2"));

    const action = vi.fn(() => Promise.resolve());

    render(
      <SignOutForm
        action={action}
        sessionUserAction={() => Promise.resolve({ status: "unavailable" })}
        userId={USER_ID}
      >
        <button type="submit">Sign out</button>
      </SignOutForm>,
    );
    screen.getByRole("button", { name: "Sign out" }).click();

    await waitFor(() => {
      expect(action).toHaveBeenCalledTimes(1);
    });
    expect((await readOfflineSnapshot(USER_ID, "d1")).status).toBe("none");
    expect((await readOfflineSnapshot("another-user", "d2")).status).toBe(
      "found",
    );
  });
});
