import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOfflineSnapshotWriter } from "./create-offline-snapshot-writer.helper";

const collected = {
  userId: "u",
  documentId: "d",
  state: new Uint8Array(1),
  title: "",
  excerpt: "",
  owner: null,
  access: "owner" as const,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  archivedAt: null,
  trashedAt: null,
  space: null,
  generation: null,
  knownClientIds: [],
  schemaVersion: "v",
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createOfflineSnapshotWriter", () => {
  it("writes at the opening, then at most once per interval", async () => {
    const save = vi.fn(() => Promise.resolve("written" as const));
    const onFirstWritten = vi.fn();
    const writer = createOfflineSnapshotWriter({
      collect: () => collected,
      save,
      onFirstWritten,
      interval: 10_000,
    });

    writer.open();
    await vi.advanceTimersByTimeAsync(0);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ isOpening: true }),
    );
    expect(onFirstWritten).toHaveBeenCalledTimes(1);

    writer.schedule();
    writer.schedule();
    await vi.advanceTimersByTimeAsync(9000);

    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ isOpening: false }),
    );
  });

  it("flush writes a pending change at once, and nothing after dispose", async () => {
    const save = vi.fn(() => Promise.resolve("written" as const));
    const writer = createOfflineSnapshotWriter({
      collect: () => collected,
      save,
      interval: 10_000,
    });

    writer.open();
    await vi.advanceTimersByTimeAsync(0);
    writer.schedule();
    writer.flush();
    await vi.advanceTimersByTimeAsync(0);

    expect(save).toHaveBeenCalledTimes(2);

    writer.schedule();
    writer.dispose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(save).toHaveBeenCalledTimes(2);
  });

  it("a throwing collect never reaches the caller", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const writer = createOfflineSnapshotWriter({
      collect: () => {
        throw new Error("boom");
      },
      save: () => Promise.resolve("written" as const),
    });

    writer.open();
    await vi.advanceTimersByTimeAsync(0);

    expect(warn).toHaveBeenCalled();
  });
});
