import { describe, expect, it } from "vitest";
import { PRESENCE_COLORS } from "./libs/constants/constants";
import { getPresenceColor } from "./libs/helpers/helpers";
import { collaborationUserValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Присутствие (ADR-0010, решение 14): цвет из закрытой палитры по id
// пользователя и форма поля `user`, которое пишет сервер.

describe("getPresenceColor", () => {
  it("один id — всегда один цвет, ключ из палитры", () => {
    const id = "6f1c2a8e-0000-4000-8000-000000000001";

    expect(getPresenceColor(id)).toBe(getPresenceColor(id));
    expect(PRESENCE_COLORS).toContain(getPresenceColor(id));
  });

  it("разные id расходятся по всей палитре", () => {
    const colors = new Set(
      Array.from({ length: 200 }, (_, index) => {
        return getPresenceColor(
          `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        );
      }),
    );

    expect(colors.size).toBe(PRESENCE_COLORS.length);
  });
});

describe("collaborationUserValidationSchema", () => {
  it("принимает id, имя, ключ палитры и версию аватара", () => {
    expect(
      collaborationUserValidationSchema.safeParse({
        id: "user",
        name: "Ada Lovelace",
        color: "teal",
        avatarVersion: null,
      }).success,
    ).toBe(true);
  });

  it("отвергает цвет не из палитры (hex, CSS) и пустой id", () => {
    for (const user of [
      { id: "user", name: "Ada", color: "#ff0000", avatarVersion: null },
      { id: "user", name: "Ada", color: "yellow", avatarVersion: null },
      { id: "", name: "Ada", color: "blue", avatarVersion: null },
      { id: "user", name: "a".repeat(101), color: "blue", avatarVersion: null },
      { name: "Ada", color: "blue", avatarVersion: null },
    ]) {
      expect(collaborationUserValidationSchema.safeParse(user).success).toBe(
        false,
      );
    }
  });

  // The room writes the avatar version with the name (ADR-0024, decision
  // 10). Required since ticket account/09: a state without it is refused.
  it("reads avatarVersion, a number or null, and refuses a state without it", () => {
    const user = { id: "user", name: "Ada", color: "teal" };

    expect(collaborationUserValidationSchema.safeParse(user).success).toBe(
      false,
    );
    expect(
      collaborationUserValidationSchema.parse({ ...user, avatarVersion: null }),
    ).toEqual({ ...user, avatarVersion: null });
    expect(
      collaborationUserValidationSchema.parse({ ...user, avatarVersion: 3 }),
    ).toEqual({ ...user, avatarVersion: 3 });

    for (const avatarVersion of [0, -2, 1.5, "3"]) {
      expect(
        collaborationUserValidationSchema.safeParse({ ...user, avatarVersion })
          .success,
      ).toBe(false);
    }
  });
});
