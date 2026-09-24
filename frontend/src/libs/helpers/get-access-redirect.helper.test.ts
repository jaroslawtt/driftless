import { describe, expect, it } from "vitest";
import { getAccessRedirect } from "./get-access-redirect.helper";

describe("getAccessRedirect", () => {
  it.each([
    ["/", false, "/sign-in"],
    ["/", true, null],
    ["/sign-in", true, "/"],
    ["/sign-in", false, null],
    ["/sign-up", true, "/"],
    ["/sign-up", false, null],
    ["/session-expired", true, null],
    ["/session-expired", false, null],
    ["/terms", false, null],
    ["/terms", true, null],
    ["/sign-in/extra", true, null],
    ["/constructor", false, null],
    // A document page: any id, known or not, is behind sign-in.
    ["/documents/weekly-plan", false, "/sign-in"],
    ["/documents/weekly-plan", true, null],
    ["/documents/no-such-document", false, "/sign-in"],
    ["/documents", false, null],
    ["/documents/", false, null],
    ["/documents/weekly-plan/extra", false, null],
    ["/documents/:id", false, "/sign-in"],
    // Новый документ — отдельная страница, тоже только после входа.
    ["/documents/new", false, "/sign-in"],
    ["/documents/new", true, null],
  ] as const)("%s, cookie: %s → %s", (pathname, hasSession, expected) => {
    expect(getAccessRedirect(pathname, hasSession)).toBe(expected);
  });
});
