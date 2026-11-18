// Settles when every picture has loaded or failed (the `load` or `error`
// event of each), or after `timeoutMs`, whichever comes first. A picture that
// is already `complete` (loaded or failed before this ran, as one in the
// server's HTML may be) counts at once; the listeners are removed when the
// wait ends. Never rejects.
const waitForImages = async (
  images: readonly HTMLImageElement[],
  timeoutMs: number,
): Promise<void> => {
  const pending = images.filter((image) => !image.complete);

  if (pending.length === 0) {
    return;
  }

  await new Promise<void>((resolve) => {
    let remaining = pending.length;
    const listeners: (() => void)[] = [];
    const finish = (): void => {
      clearTimeout(timer);

      for (const remove of listeners) {
        remove();
      }

      resolve();
    };
    const onSettled = (): void => {
      remaining -= 1;

      if (remaining === 0) {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);

    for (const image of pending) {
      image.addEventListener("load", onSettled, { once: true });
      image.addEventListener("error", onSettled, { once: true });
      listeners.push(() => {
        image.removeEventListener("load", onSettled);
        image.removeEventListener("error", onSettled);
      });
    }
  });
};

export { waitForImages };
