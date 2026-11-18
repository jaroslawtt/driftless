import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubAvatarImages } from "../user-avatar/user-avatar.test-helpers";
import { CollaboratorAvatars } from "./collaborator-avatars";
import { AvatarTone } from "~/libs/enums/enums";

const USER_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

afterEach(() => {
  vi.unstubAllGlobals();
});

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

// The avatars of the Documents lists: tiles, the table, the Recent strip and
// SharedByLabel (ADR-0024, decisions 9 and 10; ticket account/08).
describe("CollaboratorAvatars", () => {
  it("draws the picture of a person with an avatar by its versioned address", async () => {
    stubAvatarImages("load");

    const { container } = render(
      <CollaboratorAvatars
        collaborators={[
          {
            initials: "AL",
            tone: AvatarTone.MEDIUM,
            avatar: { userId: USER_ID, version: 3 },
          },
        ]}
      />,
    );

    await settle();

    const image = container.querySelector("img");

    expect(image?.getAttribute("src")).toBe(`/api/users/${USER_ID}/avatar?v=3`);
    expect(image?.getAttribute("alt")).toBe("");
    expect(container.textContent).toBe("");
  });

  it("keeps the initials without an avatar and asks for no picture", () => {
    const { container } = render(
      <CollaboratorAvatars
        collaborators={[
          { initials: "AL", tone: AvatarTone.MEDIUM, avatar: null },
        ]}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AL");
  });

  it("keeps the initials when the picture fails (a 404, no network)", async () => {
    stubAvatarImages("error");

    const { container } = render(
      <CollaboratorAvatars
        collaborators={[
          {
            initials: "AL",
            tone: AvatarTone.MEDIUM,
            avatar: { userId: USER_ID, version: 3 },
          },
        ]}
      />,
    );

    await settle();

    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AL");
  });
});
