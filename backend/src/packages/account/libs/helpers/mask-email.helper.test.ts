import { describe, expect, test } from "bun:test";
import { getEmailChangedMail } from "./get-email-changed-mail.helper";
import { maskEmail } from "./mask-email.helper";

describe("maskEmail", () => {
  test("keeps the first character of the local part, then *** and the domain", () => {
    expect(maskEmail("ada@example.com")).toBe("a***@example.com");
    expect(maskEmail("a@example.com")).toBe("a***@example.com");
    expect(maskEmail("grace.hopper+news@mail.example.org")).toBe(
      "g***@mail.example.org",
    );
  });

  test("cuts on a code point, not a UTF-16 unit", () => {
    expect(maskEmail("\u{1F600}smile@example.com")).toBe(
      "\u{1F600}***@example.com",
    );
  });
});

describe("getEmailChangedMail", () => {
  test("goes to the given address and names the new one only masked", () => {
    const mail = getEmailChangedMail({
      newEmail: "grace@example.org",
      to: "ada@example.com",
    });

    expect(mail.kind).toBe("email-changed");
    expect(mail.to).toBe("ada@example.com");
    expect(mail.subject).toBe(
      "The email of your Driftless account was changed",
    );
    expect(mail.text).toContain("g***@example.org");
    expect(mail.text).not.toContain("grace");
    expect(mail.text).not.toContain("ada@example.com");
  });
});
