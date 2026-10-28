import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleWithin } from "./settle-within.helper";

describe("settleWithin", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("обещание успело — его значение, таймер снят", async () => {
    const result = settleWithin(Promise.resolve("copies"), 1500);

    await expect(result).resolves.toBe("copies");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("обещание не успело — null по истечении срока, не раньше", async () => {
    let isSettled = false;
    const result = settleWithin(new Promise<string>(() => {}), 1500).then(
      (value) => {
        isSettled = true;

        return value;
      },
    );

    await vi.advanceTimersByTimeAsync(1499);
    expect(isSettled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBeNull();
  });

  it("отказ обещания проходит насквозь", async () => {
    await expect(
      settleWithin(Promise.reject(new Error("blocked")), 1500),
    ).rejects.toThrow("blocked");
    expect(vi.getTimerCount()).toBe(0);
  });
});
