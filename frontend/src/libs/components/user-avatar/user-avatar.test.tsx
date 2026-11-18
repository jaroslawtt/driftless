import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserAvatar } from "./user-avatar";

const USER_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

// jsdom loads no picture: the image Radix probes with answers as the test
// says, after the src is set.
const stubImages = (outcome: "error" | "load"): void => {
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("UserAvatar (ADR-0024, decision 9)", () => {
  it("draws the initials and asks for no picture without an avatar", () => {
    const { container } = render(
      <UserAvatar userId={USER_ID} avatarVersion={null} initials="AL" />,
    );

    expect(container.textContent).toBe("AL");
    expect(container.querySelector("img")).toBeNull();
  });

  it("draws the picture by its versioned address once it loads", async () => {
    stubImages("load");

    const { container } = render(
      <UserAvatar userId={USER_ID} avatarVersion={7} initials="AL" />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    const image = container.querySelector("img");

    expect(image?.getAttribute("src")).toBe(`/api/users/${USER_ID}/avatar?v=7`);
    expect(image?.getAttribute("alt")).toBe("");
    expect(container.textContent).toBe("");
  });

  it("keeps the initials when the picture fails to load (offline, a 404)", async () => {
    stubImages("error");

    const { container } = render(
      <UserAvatar userId={USER_ID} avatarVersion={7} initials="AL" />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AL");
  });
});
