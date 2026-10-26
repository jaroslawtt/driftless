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
    "%s: screen reader слышит «<email>, %s» один раз, видимая часть — «<email> · роль»",
    (role, label) => {
      renderInCell(role);

      // Имя ячейки — только скрытый текст: видимые куски с точкой скрыты
      // от screen reader, иначе email и роль прозвучали бы дважды.
      expect(
        screen.getByRole("cell", { name: `ada@example.com, ${label}` }),
      ).toBeInTheDocument();
      expect(screen.getByText("ada@example.com")).toBeVisible();
      expect(screen.getByText("·")).toBeVisible();
      expect(screen.getByText(label)).toBeVisible();
    },
  );
});
