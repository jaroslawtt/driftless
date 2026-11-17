import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doc } from "yjs";
import { type CollaborationConnectionState } from "../types/types";
import { useOfflineSnapshot } from "./use-offline-snapshot.hook";

// The page's snapshot writer and its deletion (ADR-0023, decision 2): after
// a final status nothing more is saved, and a write in flight cannot undo
// the deletion.

const USER_ID = "user-id";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const store = vi.hoisted(() => ({
  save: vi.fn<(input: unknown) => Promise<"written">>(),
  remove: vi.fn<(userId: string, documentId: string) => Promise<boolean>>(),
}));

vi.mock("~/libs/packages/offline-snapshots/offline-snapshots", async () => {
  const actual = await vi.importActual<
    typeof import("~/libs/packages/offline-snapshots/offline-snapshots")
  >("~/libs/packages/offline-snapshots/offline-snapshots");

  return {
    createOfflineSnapshotWriter: actual.createOfflineSnapshotWriter,
    isOfflineStorageAvailable: () => true,
    requestPersistentStorage: vi.fn(() => Promise.resolve(false)),
    saveOfflineSnapshot: store.save,
    removeOfflineSnapshot: store.remove,
  };
});

vi.mock("~/libs/packages/local-copies/local-copies", () => ({
  readDocumentIdsWithLocalCopies: vi.fn(() => Promise.resolve(new Set())),
}));

type Status = CollaborationConnectionState["status"];

const renderSnapshotHook = (status: Status) => {
  const yDocument = new Doc();
  const knownClientIds = { current: new Set<number>() };
  let generation = { current: { current: null as null | string } };
  const make = (current: Status) => ({
    userId: USER_ID,
    documentId: DOCUMENT_ID,
    access: "owner" as const,
    isTrashed: false,
    isArchived: false,
    yDocument,
    knownClientIds,
    generation,
    info: null,
    connection: { isSynced: true, status: current },
  });
  const view = renderHook(
    (props: ReturnType<typeof make>) => {
      useOfflineSnapshot(props);
    },
    { initialProps: make(status) },
  );

  return {
    yDocument,
    setStatus: (next: Status): void => {
      view.rerender(make(next));
    },
    // A dependency of the writer's effect changes, as a new page state would.
    changeDependencies: (next: Status): void => {
      generation = { current: { current: null } };
      view.rerender(make(next));
    },
    unmount: view.unmount,
  };
};

const flushMicrotasks = async (): Promise<void> => {
  await act(async () => {
    for (let index = 0; index < 5; index++) {
      await Promise.resolve();
    }
  });
};

const touch = (yDocument: Doc): void => {
  yDocument.getMap("m").set("k", Math.random());
};

beforeEach(() => {
  store.save.mockReset().mockResolvedValue("written");
  store.remove.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useOfflineSnapshot", () => {
  it.each(["access-revoked", "deleted", "unavailable"] as const)(
    "deletes the snapshot on %s and writes nothing after it",
    async (status) => {
      const page = renderSnapshotHook("saved");

      await flushMicrotasks();

      expect(store.save).toHaveBeenCalledTimes(1);

      page.setStatus(status);
      await flushMicrotasks();

      expect(store.remove).toHaveBeenCalledWith(USER_ID, DOCUMENT_ID);

      touch(page.yDocument);
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      page.unmount();
      await flushMicrotasks();

      expect(store.save).toHaveBeenCalledTimes(1);
    },
  );

  it("makes no new writer after a final status when the effect runs again", async () => {
    const page = renderSnapshotHook("saved");

    await flushMicrotasks();
    page.setStatus("access-revoked");
    await flushMicrotasks();
    page.changeDependencies("access-revoked");
    await flushMicrotasks();

    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it("does not delete while the status is not final", async () => {
    renderSnapshotHook("saved");
    await flushMicrotasks();

    expect(store.remove).not.toHaveBeenCalled();
  });

  it("deletes only after a write in flight has ended", async () => {
    let finish: (value: "written") => void = () => undefined;
    const order: string[] = [];

    store.save.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = (value) => {
            order.push("save");
            resolve(value);
          };
        }),
    );
    store.remove.mockImplementation(() => {
      order.push("remove");

      return Promise.resolve(true);
    });

    const page = renderSnapshotHook("saved");

    await flushMicrotasks();
    page.setStatus("access-revoked");
    await flushMicrotasks();

    expect(store.remove).not.toHaveBeenCalled();

    finish("written");
    await flushMicrotasks();

    expect(order).toEqual(["save", "remove"]);
  });

  it("stops writing on session-changed without deleting", async () => {
    const page = renderSnapshotHook("saved");

    await flushMicrotasks();
    page.setStatus("session-changed");
    touch(page.yDocument);
    page.unmount();
    await flushMicrotasks();

    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.remove).not.toHaveBeenCalled();
  });

  it("stops writing and deletes on signed-out", async () => {
    const page = renderSnapshotHook("saved");

    await flushMicrotasks();
    page.setStatus("signed-out");
    touch(page.yDocument);
    page.unmount();
    await flushMicrotasks();

    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.remove).toHaveBeenCalledWith(USER_ID, DOCUMENT_ID);
  });
});
