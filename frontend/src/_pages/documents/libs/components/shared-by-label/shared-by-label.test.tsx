import { cleanup, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SharedByLabel } from "./shared-by-label";
import { stubAvatarImages } from "~/libs/components/user-avatar/user-avatar.test-helpers";

const OWNER_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";

const renderInCell = (
  role: "editor" | "viewer",
  ownerAvatar: null | { userId: string; version: number } = null,
): void => {
  render(
    <table>
      <tbody>
        <tr>
          <td>
            <SharedByLabel
              sharing={{
                ownerEmail: "ada@example.com",
                ownerFullName: "Ada Lovelace",
                ownerAvatar,
                role,
              }}
            />
          </td>
        </tr>
      </tbody>
    </table>,
  );
};

// Вид «<email> · роль» ушёл вместе с колонкой Owner таблицы (ADR-0015,
// тикет documents-redesign/04): остались плитка и полоса «Recent».
describe("SharedByLabel", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  // ADR-0024, decision 10 (ticket account/08): the owner's picture on the
  // tile and in the Recent strip, the initials until it loads.
  it("рисует аватар владельца по его адресу с ?v=, имя для screen reader прежнее", async () => {
    stubAvatarImages("load");
    renderInCell("viewer", { userId: OWNER_ID, version: 9 });

    await act(async () => {
      await Promise.resolve();
    });

    expect(
      screen
        .getByRole("cell", {
          name: "Shared by Ada Lovelace, ada@example.com, Can view",
        })
        .querySelector("img"),
    ).toHaveAttribute("src", `/api/users/${OWNER_ID}/avatar?v=9`);
    expect(screen.queryByText("AL")).toBeNull();
  });

  it.each([
    ["editor", "Can edit"],
    ["viewer", "Can view"],
  ] as const)(
    "%s: только аватар владельца и подсказка к нему; email и роль не видны, screen reader слышит «Shared by <имя>, <email>, %s»",
    (role, label) => {
      renderInCell(role);

      expect(
        screen.getByRole("cell", {
          name: `Shared by Ada Lovelace, ada@example.com, ${label}`,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText("AL")).toBeVisible();
      expect(screen.getByText("AL")).toHaveClass("bg-avatar-medium");
      expect(screen.queryByText("ada@example.com")).toBeNull();
      expect(screen.queryByText("·")).toBeNull();
      expect(screen.queryByText(label)).toBeNull();
      expect(screen.getByText("AL").closest("[title]")).toHaveAttribute(
        "title",
        `Ada Lovelace · ada@example.com · ${label}`,
      );
    },
  );
});
