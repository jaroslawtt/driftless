import { describe, expect, it } from "vitest";
import { getPathWithNext } from "./get-path-with-next.helper";

describe("getPathWithNext", () => {
  it("добавляет проверенный next, закодированный как параметр", () => {
    expect(getPathWithNext("/sign-in", "/share/abc?x=1")).toBe(
      "/sign-in?next=%2Fshare%2Fabc%3Fx%3D1",
    );
  });

  it.each([
    null,
    undefined,
    "",
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    ["/share/abc"],
  ])("без next или с опасным (%j) — путь как есть", (next) => {
    expect(getPathWithNext("/sign-in", next)).toBe("/sign-in");
  });

  it("корень в next не добавляет: туда и так ведёт вход", () => {
    expect(getPathWithNext("/sign-in", "/")).toBe("/sign-in");
  });
});
