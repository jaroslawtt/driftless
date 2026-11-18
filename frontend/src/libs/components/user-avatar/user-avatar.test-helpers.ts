import { vi } from "vitest";

// jsdom loads no picture: the image Radix's Avatar probes with answers as
// the test says, after the src is set ("load" or "error", which is what a
// 404, a refused session or no network give). Undo with
// `vi.unstubAllGlobals()`.
const stubAvatarImages = (outcome: "error" | "load"): void => {
  class FakeImage {
    private readonly listeners = new Map<string, (event: Event) => void>();

    public complete = false;

    public naturalWidth = 0;

    public crossOrigin: null | string = null;

    public addEventListener(
      type: string,
      listener: (event: Event) => void,
    ): void {
      this.listeners.set(type, listener);
    }

    public removeEventListener(type: string): void {
      this.listeners.delete(type);
    }

    public set src(_value: string) {
      queueMicrotask(() => {
        if (outcome === "load") {
          this.complete = true;
          this.naturalWidth = 256;
        }

        this.listeners.get(outcome)?.({
          currentTarget: this,
        } as unknown as Event);
      });
    }
  }

  vi.stubGlobal("Image", FakeImage);
};

export { stubAvatarImages };
