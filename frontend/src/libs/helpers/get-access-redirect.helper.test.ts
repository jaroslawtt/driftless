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
  ] as const)("%s, cookie: %s → %s", (pathname, hasSession, expected) => {
    expect(getAccessRedirect(pathname, hasSession)).toBe(expected);
  });
});
