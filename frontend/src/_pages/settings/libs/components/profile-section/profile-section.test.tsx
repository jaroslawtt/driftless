import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileSection } from "./profile-section";
import { accountProfileUpdateAction } from "~/packages/users/users";

vi.mock("~/packages/users/users", () => ({
  accountAvatarRemoveAction: vi.fn(),
  accountAvatarUploadAction: vi.fn(),
  accountProfileUpdateAction: vi.fn(),
}));

const USER = {
  id: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
  email: "ada@example.com",
  fullName: "Ada Lovelace",
};

const onChanged = vi.fn();

const renderProfile = () => {
  return render(
    <ProfileSection
      userId={USER.id}
      avatarVersion={null}
      onAvatarChanged={vi.fn()}
      fullName={USER.fullName}
      onChanged={onChanged}
    />,
  );
};

const field = (): HTMLElement => screen.getByLabelText("Full name");

const bar = (): HTMLElement | null => {
  return screen.queryByText("Unsaved changes")?.parentElement ?? null;
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("ProfileSection: the bar of unsaved changes", () => {
  it("is a card named Profile with the photo and the name as rows, and no bar while the name is as saved", () => {
    renderProfile();

    const card = screen.getByRole("region", { name: "Profile" });

    expect(
      within(card).getByRole("heading", { level: 2, name: "Profile" }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: "Upload photo" }),
    ).toBeInTheDocument();
    expect(field()).toHaveValue("Ada Lovelace");
    expect(bar()).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("appears when the name differs and goes when it is typed back", () => {
    renderProfile();

    fireEvent.input(field(), { target: { value: "Grace Hopper" } });

    expect(bar()).not.toBeNull();
    expect(
      within(bar() as HTMLElement).getByRole("button", { name: "Discard" }),
    ).toBeInTheDocument();
    expect(
      within(bar() as HTMLElement).getByRole("button", { name: "Save" }),
    ).toBeInTheDocument();

    fireEvent.input(field(), { target: { value: "Ada Lovelace" } });

    expect(bar()).toBeNull();
  });

  it("Discard puts the saved name back and sends nothing", () => {
    renderProfile();

    fireEvent.input(field(), { target: { value: "Grace Hopper" } });
    screen.getByRole("button", { name: "Discard" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(field()).toHaveValue("Ada Lovelace");
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(accountProfileUpdateAction).not.toHaveBeenCalled();
  });

  it("Save calls the action with the trimmed name, then says so and the bar goes", async () => {
    vi.mocked(accountProfileUpdateAction).mockResolvedValue({
      status: "success",
      data: { user: { ...USER, fullName: "Grace Hopper" } },
    });
    renderProfile();

    fireEvent.input(field(), { target: { value: " Grace Hopper " } });
    await act(async () => {
      screen.getByRole("button", { name: "Save" }).focus();
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });

    expect(accountProfileUpdateAction).toHaveBeenCalledExactlyOnceWith({
      fullName: "Grace Hopper",
    });
    expect(await screen.findByText("Name saved.")).toHaveAttribute(
      "role",
      "status",
    );
    expect(field()).toHaveValue("Grace Hopper");
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(onChanged).toHaveBeenCalledWith({
      ...USER,
      fullName: "Grace Hopper",
    });
  });
});
