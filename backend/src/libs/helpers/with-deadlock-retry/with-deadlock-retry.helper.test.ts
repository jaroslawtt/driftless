import { describe, expect, test } from "bun:test";
import { withDeadlockRetry } from "./with-deadlock-retry.helper";

const deadlock = (): Error =>
  Object.assign(new Error("Failed query"), { cause: { code: "40P01" } });

describe("withDeadlockRetry", () => {
  test("returns the result of a run that succeeds", async () => {
    expect(await withDeadlockRetry(() => Promise.resolve(7))).toBe(7);
  });

  test("runs again after a deadlock, on the error itself or on its cause", async () => {
    let runs = 0;

    const result = await withDeadlockRetry(() => {
      runs += 1;

      if (runs === 1) return Promise.reject(deadlock());
      if (runs === 2) {
        return Promise.reject(Object.assign(new Error("x"), { code: "40P01" }));
      }

      return Promise.resolve("done");
    });

    expect(result).toBe("done");
    expect(runs).toBe(3);
  });

  test("any other error is thrown at once, without a repeat", async () => {
    let runs = 0;
    const failure = Object.assign(new Error("unique"), {
      cause: { code: "23505" },
    });

    await expect(
      withDeadlockRetry(() => {
        runs += 1;

        return Promise.reject(failure);
      }),
    ).rejects.toBe(failure);
    expect(runs).toBe(1);
  });

  test("after three deadlocks the error goes out", async () => {
    let runs = 0;

    await expect(
      withDeadlockRetry(
        () => {
          runs += 1;

          return Promise.reject(deadlock());
        },
        { attempts: 3 },
      ),
    ).rejects.toMatchObject({ cause: { code: "40P01" } });
    expect(runs).toBe(3);
  });
});
