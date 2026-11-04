import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SharedByLabel } from "./shared-by-label";

const renderInCell = (role: "editor" | "viewer"): void => {
  render(
    <table>
      <tbody>
        <tr>
          <td>
            <SharedByLabel
              sharing={{
                ownerEmail: "ada@example.com",
                ownerFullName: "Ada Lovelace",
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
