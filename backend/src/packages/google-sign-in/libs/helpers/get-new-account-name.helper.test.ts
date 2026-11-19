import { describe, expect, test } from "bun:test";
import { getNewAccountName } from "./get-new-account-name.helper";

const graphemes = (value: string): number => {
  return Array.from(new Intl.Segmenter().segment(value)).length;
};

describe("getNewAccountName", () => {
  test("takes the name of the token", () => {
    expect(
      getNewAccountName({ email: "ada@example.com", name: "Ada Lovelace" }),
    ).toBe("Ada Lovelace");
  });

  test("falls back to the address up to the @ without a name or with a blank one", () => {
    expect(getNewAccountName({ email: "ada.l@example.com", name: null })).toBe(
      "ada.l",
    );
    expect(
      getNewAccountName({ email: "ada.l@example.com", name: " \u0000 " }),
    ).toBe("ada.l");
  });

  test("removes control characters", () => {
    expect(
      getNewAccountName({
        email: "a@example.com",
        name: "Ada\u0000\n Lovelace",
      }),
    ).toBe("Ada Lovelace");
  });

  test("cuts to 100 graphemes without splitting one", () => {
    const name = getNewAccountName({
      email: "a@example.com",
      name: "👩‍👩‍👧".repeat(150),
    });

    expect(graphemes(name)).toBe(100);
    expect(name).toBe("👩‍👩‍👧".repeat(100));
  });

  test("pads a name shorter than two characters with the address", () => {
    expect(getNewAccountName({ email: "a@example.com", name: "A" })).toBe(
      "A a@example.com",
    );
    expect(getNewAccountName({ email: "a@example.com", name: null })).toBe(
      "a a@example.com",
    );
  });
});
