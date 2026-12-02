import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SettingsCard } from "./settings-card";

describe("SettingsCard", () => {
  it("shows its title and description by default", () => {
    render(
      <SettingsCard id="card" title="Profile" description="How others see you.">
        <div>row</div>
      </SettingsCard>,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Profile" }),
    ).not.toHaveClass("sr-only");
    expect(screen.getByText("How others see you.")).toBeInTheDocument();
  });

  it("danger: no visible header, the region still named by its h2", () => {
    render(
      <SettingsCard id="card" title="Delete account" tone="danger">
        <div>row</div>
      </SettingsCard>,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Delete account" }),
    ).toHaveClass("sr-only");
    expect(screen.getByRole("region", { name: "Delete account" })).toHaveClass(
      "border-destructive/30",
    );
    expect(screen.queryByText("Danger zone")).not.toBeInTheDocument();
  });

  it("danger: holds its hidden h2, so the heading can't stretch the page", () => {
    // An sr-only h2 is absolutely positioned; without a positioned card it
    // escaped the scrolling pane and made the whole window scroll.
    render(
      <SettingsCard id="card" title="Delete account" tone="danger">
        <div>row</div>
      </SettingsCard>,
    );

    expect(screen.getByRole("region", { name: "Delete account" })).toHaveClass(
      "relative",
    );
  });
});
