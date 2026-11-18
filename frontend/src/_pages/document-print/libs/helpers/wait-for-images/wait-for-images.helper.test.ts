import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitForImages } from "./wait-for-images.helper";

// Страница печати ждёт картинки (ADR-0025, решение 3).

const createImage = (isComplete: boolean): HTMLImageElement => {
  const image = document.createElement("img");

  Object.defineProperty(image, "complete", { value: isComplete });

  return image;
};

describe("waitForImages", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("не ждёт, когда картинок нет или все уже загружены", async () => {
    await waitForImages([], 15_000);
    await waitForImages([createImage(true), createImage(true)], 15_000);
  });

  it("ждёт load или error каждой незавершённой картинки и не раньше", async () => {
    const [first, second, done] = [
      createImage(false),
      createImage(false),
      createImage(true),
    ] as const;
    const settled = vi.fn();
    const wait = waitForImages([first, second, done], 15_000).then(settled);

    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();

    first.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();

    // Ошибка тоже завершает ожидание: сломанная картинка не держит печать.
    second.dispatchEvent(new Event("error"));
    await wait;
    expect(settled).toHaveBeenCalledOnce();
  });

  it("не ждёт дольше потолка, если картинка так и не ответила", async () => {
    const settled = vi.fn();
    const wait = waitForImages([createImage(false)], 15_000).then(settled);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await wait;
    expect(settled).toHaveBeenCalledOnce();
  });
});
