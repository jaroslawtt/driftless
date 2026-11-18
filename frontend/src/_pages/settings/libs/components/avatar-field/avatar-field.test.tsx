import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cropAvatar } from "../../helpers/helpers";
import { AvatarField } from "./avatar-field";
import {
  accountAvatarRemoveAction,
  accountAvatarUploadAction,
} from "~/packages/users/users";

vi.mock("~/packages/users/users", () => ({
  accountAvatarRemoveAction: vi.fn(),
  accountAvatarUploadAction: vi.fn(),
}));

vi.mock("../../helpers/helpers", () => ({ cropAvatar: vi.fn() }));

const USER_ID = "8c2b0a3e-1f4d-4b6a-9e2c-7d5f3a1b0c9e";

const renderField = (avatarVersion: null | number = null) => {
  const onChanged = vi.fn();

  render(
    <AvatarField
      userId={USER_ID}
      initials="AL"
      avatarVersion={avatarVersion}
      onChanged={onChanged}
    />,
  );

  return { onChanged };
};

const choose = (file: File): void => {
  fireEvent.change(screen.getByLabelText("Choose a photo"), {
    target: { files: [file] },
  });
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("AvatarField (ADR-0024, decision 9)", () => {
  it("sends the cropped picture, not the chosen file, and reports the new version", async () => {
    const cropped = new Blob([new Uint8Array([1, 2, 3])], {
      type: "image/webp",
    });

    vi.mocked(cropAvatar).mockResolvedValue(cropped);
    vi.mocked(accountAvatarUploadAction).mockResolvedValue({
      status: "success",
      data: { avatarVersion: 7 },
    });

    const { onChanged } = renderField();
    const file = new File(["big"], "me.jpg", { type: "image/jpeg" });

    choose(file);

    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledWith(7);
    });

    expect(cropAvatar).toHaveBeenCalledWith(file);

    const form = vi.mocked(accountAvatarUploadAction).mock.calls[0]?.[0];

    expect(form?.get("avatar")).toBeInstanceOf(Blob);
    expect((form?.get("avatar") as Blob).size).toBe(3);
    expect(screen.getByRole("status")).toHaveTextContent("Photo updated.");
  });

  it("refuses a picture the browser cannot read without sending anything", async () => {
    vi.mocked(cropAvatar).mockResolvedValue(null);

    const { onChanged } = renderField();

    choose(new File(["x"], "x.svg", { type: "image/svg+xml" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This picture can't be used",
    );
    expect(accountAvatarUploadAction).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and keeps the avatar as it was", async () => {
    vi.mocked(cropAvatar).mockResolvedValue(new Blob([new Uint8Array(4)]));
    vi.mocked(accountAvatarUploadAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });

    const { onChanged } = renderField(3);

    choose(new File(["x"], "x.png", { type: "image/png" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many attempts. Try again later.",
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("has Remove only with an avatar; Remove reports null", async () => {
    vi.mocked(accountAvatarRemoveAction).mockResolvedValue({
      status: "success",
      data: null,
    });

    renderField(null);
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();

    const { onChanged } = renderField(5);

    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));

    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledWith(null);
    });
    expect(screen.getAllByRole("status").at(-1)).toHaveTextContent(
      "Photo removed.",
    );
  });

  it("runs one request at a time: buttons are aria-disabled and a second press is ignored", async () => {
    let finish: (value: { status: "success"; data: null }) => void = () => {};

    vi.mocked(accountAvatarRemoveAction).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );

    renderField(5);

    const remove = screen.getByRole("button", { name: "Remove photo" });

    fireEvent.click(remove);
    fireEvent.click(remove);

    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("button", { name: "Upload photo" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(accountAvatarRemoveAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish({ status: "success", data: null });
    });
  });
});
