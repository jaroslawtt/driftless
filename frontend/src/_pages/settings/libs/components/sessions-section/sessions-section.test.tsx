import { type AccountSessionDto } from "@shared/index";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SessionsSection } from "./sessions-section";

vi.mock("~/packages/users/users", () => ({
  accountSessionRevokeAction: vi.fn(),
  accountSessionsRevokeOthersAction: vi.fn(),
}));

const LAPTOP: AccountSessionDto = {
  id: "9b2f6a1e-6c1d-4f7e-9a3b-2d4c6e8f0a1b",
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  createdAt: "2026-11-14T12:00:00.000Z",
  lastUsedAt: "2026-11-17T12:00:00.000Z",
  isCurrent: true,
};
const PHONE: AccountSessionDto = {
  id: "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b",
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  createdAt: "2026-11-10T12:00:00.000Z",
  lastUsedAt: "2026-11-15T12:00:00.000Z",
  isCurrent: false,
};

const renderSessions = (items: AccountSessionDto[]) => {
  return render(
    <SessionsSection
      list={{ status: "loaded", items, readAt: "2026-11-17T12:00:00.000Z" }}
      onReload={() => Promise.resolve()}
    />,
  );
};

describe("SessionsSection: device rows", () => {
  it("draws a laptop or a phone by the user agent and marks this device with a badge", () => {
    renderSessions([LAPTOP, PHONE]);

    const card = screen.getByRole("region", { name: "Sessions" });
    const [current, other] = within(card).getAllByRole("listitem");

    expect(
      current
        ?.querySelector("[data-device-kind]")
        ?.getAttribute("data-device-kind"),
    ).toBe("laptop");
    expect(
      other
        ?.querySelector("[data-device-kind]")
        ?.getAttribute("data-device-kind"),
    ).toBe("phone");
    expect(
      within(current as HTMLElement).getByText("This device"),
    ).toHaveAttribute("data-slot", "badge");
    expect(within(other as HTMLElement).queryByText("This device")).toBeNull();
    expect(
      within(other as HTMLElement).getByRole("button", {
        name: "Sign out of Safari on iOS, last used 2 days ago",
      }),
    ).toBeInTheDocument();
  });

  it("ends with a footer that counts the sessions and offers to end the others", () => {
    renderSessions([LAPTOP, PHONE]);

    const card = screen.getByRole("region", { name: "Sessions" });

    expect(within(card).getByText("2 active sessions")).toBeInTheDocument();
    expect(
      within(card).getByRole("button", {
        name: "Sign out of all other sessions",
      }),
    ).toBeInTheDocument();
  });

  it("counts one session and offers nothing to end when only this device is signed in", () => {
    renderSessions([LAPTOP]);

    const card = screen.getByRole("region", { name: "Sessions" });

    expect(within(card).getByText("1 active session")).toBeInTheDocument();
    expect(within(card).queryByRole("button")).toBeNull();
  });
});
