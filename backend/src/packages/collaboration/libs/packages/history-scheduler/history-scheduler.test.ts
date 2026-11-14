import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { HistoryScheduler } from "./history-scheduler";

const TIMING = {
  idleDelay: 30_000,
  maxAttempts: 3,
  maxDelay: 300_000,
  retryDelay: 10_000,
};
const ID = "00000000-0000-4000-8000-000000000001";

// Let promise continuations run after a controlled timer fired.
const settleMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
};
const advance = async (ms: number): Promise<void> => {
  jest.advanceTimersByTime(ms);
  await settleMicrotasks();
};

const setUp = (outcomes: ("fail" | "ok")[] = []) => {
  const calls: { documentId: string; reason: string }[] = [];
  const scheduler = new HistoryScheduler({
    capture: async (documentId, reason) => {
      calls.push({ documentId, reason });
      if (outcomes.shift() === "fail") throw new Error("database down");
    },
    timing: TIMING,
  });
  return { calls, scheduler };
};

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe("automatic history schedule", () => {
  test("records one point 30 s after the last change, not earlier", async () => {
    const { calls, scheduler } = setUp();
    scheduler.noteChange(ID);
    await advance(29_999);
    expect(calls).toHaveLength(0);
    await advance(1);
    expect(calls).toEqual([{ documentId: ID, reason: "changed" }]);
    // The entry and its timers are gone: nothing waits for a second point.
    expect(scheduler.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
    await advance(600_000);
    expect(calls).toHaveLength(1);
  });

  test("every change restarts the idle timer", async () => {
    const { calls, scheduler } = setUp();
    scheduler.noteChange(ID);
    await advance(20_000);
    scheduler.noteChange(ID);
    await advance(20_000);
    expect(calls).toHaveLength(0);
    await advance(10_000);
    expect(calls).toHaveLength(1);
  });

  test("continuous edits get a point 5 min after the first uncovered one", async () => {
    const { calls, scheduler } = setUp();
    for (let elapsed = 0; elapsed < 300_000; elapsed += 10_000) {
      scheduler.noteChange(ID);
      await advance(10_000);
    }
    expect(calls).toHaveLength(1);
    // The next window starts from the first change after that point.
    for (let elapsed = 0; elapsed < 290_000; elapsed += 10_000) {
      scheduler.noteChange(ID);
      await advance(10_000);
    }
    expect(calls).toHaveLength(1);
    await advance(10_000);
    expect(calls).toHaveLength(2);
  });

  test("an open without edits is only a check, and edits override its reason", async () => {
    const { calls, scheduler } = setUp();
    scheduler.noteOpened(ID);
    scheduler.noteOpened(ID);
    expect(jest.getTimerCount()).toBe(1);
    await advance(30_000);
    expect(calls).toEqual([{ documentId: ID, reason: "opened" }]);
    scheduler.noteOpened(ID);
    scheduler.noteChange(ID);
    await advance(30_000);
    expect(calls.at(-1)?.reason).toBe("changed");
    expect(calls).toHaveLength(2);
  });

  test("a failed capture is retried a bounded number of times, then dropped", async () => {
    const { calls, scheduler } = setUp(["fail", "fail", "fail", "ok"]);
    scheduler.noteChange(ID);
    await advance(30_000);
    await advance(10_000);
    await advance(10_000);
    expect(calls).toHaveLength(3);
    await advance(600_000);
    expect(calls).toHaveLength(3);
    expect(scheduler.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
    // A new change starts afresh.
    scheduler.noteChange(ID);
    await advance(30_000);
    expect(calls).toHaveLength(4);
  });

  test("a change accepted while a capture runs gets a later point", async () => {
    const calls: string[] = [];
    let release: () => void = () => {};
    const scheduler = new HistoryScheduler({
      capture: async () => {
        calls.push("start");
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      timing: TIMING,
    });
    scheduler.noteChange(ID);
    await advance(30_000);
    expect(calls).toEqual(["start"]);
    scheduler.noteChange(ID);
    await advance(30_000);
    // Never two captures of one document at once.
    expect(calls).toEqual(["start"]);
    release();
    await settleMicrotasks();
    await advance(30_000);
    expect(calls).toEqual(["start", "start"]);
    release();
    await settleMicrotasks();
    expect(scheduler.size).toBe(0);
  });

  test("settle records pending work at once, once, and drops failures", async () => {
    const { calls, scheduler } = setUp(["fail"]);
    await scheduler.settle(ID);
    expect(calls).toHaveLength(0);
    scheduler.noteChange(ID);
    await scheduler.settle(ID);
    expect(calls).toHaveLength(1);
    // The failure is not retried after the room is gone.
    expect(scheduler.size).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
    scheduler.noteChange(ID);
    await scheduler.settle(ID);
    await scheduler.settle(ID);
    expect(calls).toHaveLength(2);
  });

  test("forget and stop leave no timers and plan nothing afterwards", async () => {
    const { calls, scheduler } = setUp();
    scheduler.noteChange(ID);
    scheduler.noteOpened("other");
    scheduler.forget(ID);
    expect(jest.getTimerCount()).toBe(1);
    scheduler.stop();
    expect(jest.getTimerCount()).toBe(0);
    scheduler.noteChange(ID);
    await advance(600_000);
    expect(calls).toHaveLength(0);
    expect(scheduler.size).toBe(0);
  });
});
