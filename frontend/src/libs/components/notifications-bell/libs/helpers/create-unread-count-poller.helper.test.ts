import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type UnreadCountRead } from "../types/types";
import { createUnreadCountPoller } from "./create-unread-count-poller.helper";

const setVisibility = (state: "hidden" | "visible"): void => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

type Deferred = {
  promise: Promise<UnreadCountRead>;
  resolve: (value: UnreadCountRead) => void;
};

const defer = (): Deferred => {
  let resolve: Deferred["resolve"] = () => undefined;
  const promise = new Promise<UnreadCountRead>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

const success = (unreadCount: number): UnreadCountRead => ({
  status: "success",
  unreadCount,
});

const create = (
  read: () => Promise<UnreadCountRead>,
): {
  poller: ReturnType<typeof createUnreadCountPoller>;
  onCount: ReturnType<typeof vi.fn>;
  onUnauthorized: ReturnType<typeof vi.fn>;
} => {
  const onCount = vi.fn();
  const onUnauthorized = vi.fn();
  const poller = createUnreadCountPoller({ read, onCount, onUnauthorized });

  return { poller, onCount, onUnauthorized };
};

// Lets the promise chain of a settled read run.
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  setVisibility("visible");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createUnreadCountPoller", () => {
  it("reads at once on start and then every 30 s while the tab is visible", async () => {
    const read = vi.fn(() => Promise.resolve(success(3)));
    const { poller, onCount } = create(read);

    poller.start();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(onCount).toHaveBeenLastCalledWith(3);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(read).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("has no timer on a hidden tab, and reads at once when it is shown again", async () => {
    const read = vi.fn(() => Promise.resolve(success(1)));
    const { poller } = create(read);

    poller.start();
    await flush();
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(5 * 30_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    setVisibility("visible");
    await flush();
    expect(read).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(read).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("reads when the window gets focus", async () => {
    const read = vi.fn(() => Promise.resolve(success(1)));
    const { poller } = create(read);

    poller.start();
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    window.dispatchEvent(new Event("focus"));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("makes one read of the requests inside 5 s, taken when the 5 s are over", async () => {
    const read = vi.fn(() => Promise.resolve(success(1)));
    const { poller } = create(read);

    poller.start();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    poller.request();
    poller.request();
    window.dispatchEvent(new Event("focus"));
    setVisibility("visible");
    await flush();
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3999);
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);

    // The 5 s window runs from that read.
    poller.request();
    await vi.advanceTimersByTimeAsync(4999);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("a request after 5 s reads at once", async () => {
    const read = vi.fn(() => Promise.resolve(success(1)));
    const { poller } = create(read);

    poller.start();
    await flush();
    await vi.advanceTimersByTimeAsync(5000);
    poller.request();
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("an error or a lost request skips the read silently and the timer goes on", async () => {
    const read = vi
      .fn<() => Promise<UnreadCountRead>>()
      .mockResolvedValueOnce(success(2))
      .mockResolvedValueOnce({ status: "error" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(success(5));
    const { poller, onCount, onUnauthorized } = create(read);

    poller.start();
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onCount).toHaveBeenCalledTimes(1);
    expect(onCount).toHaveBeenLastCalledWith(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(onCount).toHaveBeenLastCalledWith(5);
    expect(onUnauthorized).not.toHaveBeenCalled();
    poller.stop();
  });

  it("a 429 skips reads until its Retry-After, then the timer reads again", async () => {
    const read = vi
      .fn<() => Promise<UnreadCountRead>>()
      .mockResolvedValueOnce({ status: "rate-limited", retryAfterSeconds: 40 })
      .mockResolvedValue(success(4));
    const { poller, onCount } = create(read);

    poller.start();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);

    // The 30 s tick and a focus fall inside the 40 s.
    await vi.advanceTimersByTimeAsync(30_000);
    window.dispatchEvent(new Event("focus"));
    poller.request();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(onCount).toHaveBeenLastCalledWith(4);
    poller.stop();
  });

  it("a 429 without a readable Retry-After skips a default few seconds", async () => {
    const read = vi
      .fn<() => Promise<UnreadCountRead>>()
      .mockResolvedValueOnce({
        status: "rate-limited",
        retryAfterSeconds: null,
      })
      .mockResolvedValue(success(4));
    const { poller } = create(read);

    poller.start();
    await flush();
    await vi.advanceTimersByTimeAsync(4999);
    poller.request();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    poller.request();
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("a 401 stops the timer and the listeners and tells the owner once", async () => {
    const read = vi
      .fn<() => Promise<UnreadCountRead>>()
      .mockResolvedValue({ status: "unauthorized" });
    const { poller, onUnauthorized, onCount } = create(read);

    poller.start();
    await flush();
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(120_000);
    window.dispatchEvent(new Event("focus"));
    poller.request();
    setVisibility("visible");
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onCount).not.toHaveBeenCalled();
  });

  it("stop cancels the timers and drops an answer that is still out", async () => {
    const pending = defer();
    const read = vi.fn(() => pending.promise);
    const { poller, onCount, onUnauthorized } = create(read);

    poller.start();
    await flush();
    poller.stop();
    expect(vi.getTimerCount()).toBe(0);

    pending.resolve(success(9));
    await flush();
    expect(onCount).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event("focus"));
    expect(read).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("a 401 that arrives after stop does not navigate", async () => {
    const pending = defer();
    const { poller, onUnauthorized } = create(() => pending.promise);

    poller.start();
    await flush();
    poller.stop();
    pending.resolve({ status: "unauthorized" });
    await flush();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("an answer superseded by a newer count is dropped", async () => {
    const pending = defer();
    const { poller, onCount } = create(() => pending.promise);

    poller.start();
    await flush();
    poller.supersede();
    pending.resolve(success(9));
    await flush();
    expect(onCount).not.toHaveBeenCalled();
    poller.stop();
  });

  it("a request made while a read is out makes one more read after the gap", async () => {
    const first = defer();
    const read = vi
      .fn<() => Promise<UnreadCountRead>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(success(2));
    const { poller, onCount } = create(read);

    poller.start();
    await flush();
    poller.request();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);

    first.resolve(success(1));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(onCount).toHaveBeenNthCalledWith(1, 1);
    expect(onCount).toHaveBeenLastCalledWith(2);
    poller.stop();
  });

  it("starting a hidden tab reads once and sets no timer", async () => {
    setVisibility("hidden");
    const read = vi.fn(() => Promise.resolve(success(1)));
    const { poller } = create(read);

    poller.start();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    poller.stop();
  });
});
