import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserAvatar } from "./user-avatar";
import { stubAvatarImages } from "./user-avatar.test-helpers";

const USER_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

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
    stubAvatarImages("load");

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
    stubAvatarImages("error");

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
