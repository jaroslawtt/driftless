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

describe("SharedByLabel", () => {
  afterEach(() => {
    cleanup();
  });

  it.each([
    ["editor", "Can edit"],
    ["viewer", "Can view"],
  ] as const)(
    "%s: screen reader слышит «Shared by <имя>, <email>, %s» один раз, видимая часть — аватар владельца и «<email> · роль»",
    (role, label) => {
      renderInCell(role);

      // Имя ячейки — только скрытый текст: видимые куски с точкой скрыты
      // от screen reader, иначе email и роль прозвучали бы дважды.
      expect(
        screen.getByRole("cell", {
          name: `Shared by Ada Lovelace, ada@example.com, ${label}`,
        }),
      ).toBeInTheDocument();
      // Аватар владельца — инициалы из полного имени, тон MEDIUM.
      expect(screen.getByText("AL")).toBeVisible();
      expect(screen.getByText("AL")).toHaveClass("bg-avatar-medium");
      expect(screen.getByText("ada@example.com")).toBeVisible();
      expect(screen.getByText("·")).toBeVisible();
      expect(screen.getByText(label)).toBeVisible();
    },
  );
});
