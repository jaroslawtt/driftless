import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SharedByLabel } from "./shared-by-label";

const renderInCell = (role: "editor" | "viewer", variant?: "avatar"): void => {
  render(
    <table>
      <tbody>
        <tr>
          <td>
            <SharedByLabel
              {...(variant ? { variant } : {})}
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

  it.each([
    ["editor", "Can edit"],
    ["viewer", "Can view"],
  ] as const)(
    "variant avatar, %s: только аватар владельца и подсказка к нему; email и роль не видны, скрытый текст прежний",
    (role, label) => {
      renderInCell(role, "avatar");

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

  it("isOnSelectedRow есть только у variant full: у avatar тип его не принимает", () => {
    render(
      // @ts-expect-error the avatar variant has no isOnSelectedRow
      <SharedByLabel
        variant="avatar"
        isOnSelectedRow
        sharing={{
          ownerEmail: "ada@example.com",
          ownerFullName: "Ada Lovelace",
          role: "editor",
        }}
      />,
    );

    expect(screen.getByText("AL")).toBeVisible();

    cleanup();
    render(
      <SharedByLabel
        isOnSelectedRow
        sharing={{
          ownerEmail: "ada@example.com",
          ownerFullName: "Ada Lovelace",
          role: "editor",
        }}
      />,
    );

    expect(screen.getByText("AL")).toBeVisible();
  });
});
