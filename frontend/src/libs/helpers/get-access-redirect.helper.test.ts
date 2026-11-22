import { describe, expect, it } from "vitest";
import { getAccessRedirect } from "./get-access-redirect.helper";

describe("getAccessRedirect", () => {
  it.each([
    // Корень — место, куда вход ведёт и так: next не нужен.
    ["/", false, "/sign-in"],
    ["/", true, null],
    ["/sign-in", true, "/"],
    ["/sign-in", false, null],
    ["/sign-up", true, "/"],
    ["/sign-up", false, null],
    // Google sign-in (ADR-0026, decision 11): the link screen is for the
    // signed-out, `/auth/complete` for the signed-in; the handlers are open.
    ["/sign-in/link-google", true, "/"],
    ["/sign-in/link-google", false, null],
    ["/auth/complete", false, "/sign-in?next=%2Fauth%2Fcomplete"],
    ["/auth/complete", true, null],
    ["/api/auth/google/start", false, null],
    ["/api/auth/google/callback", false, null],
    ["/session-expired", true, null],
    ["/session-expired", false, null],
    // A published page is open to everyone (ADR-0029, decision 4).
    ["/p/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", false, null],
    ["/p/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", true, null],
    ["/terms", false, null],
    ["/terms", true, null],
    ["/sign-in/extra", true, null],
    ["/constructor", false, null],
    // A document page: any id, known or not, is behind sign-in, and sign-in
    // returns to it.
    [
      "/documents/weekly-plan",
      false,
      "/sign-in?next=%2Fdocuments%2Fweekly-plan",
    ],
    ["/documents/weekly-plan", true, null],
    [
      "/documents/no-such-document",
      false,
      "/sign-in?next=%2Fdocuments%2Fno-such-document",
    ],
    ["/documents", false, null],
    ["/documents/", false, null],
    ["/documents/weekly-plan/extra", false, null],
    ["/documents/:id", false, "/sign-in?next=%2Fdocuments%2F%3Aid"],
    // Новый документ — отдельная страница, тоже только после входа.
    ["/documents/new", false, "/sign-in?next=%2Fdocuments%2Fnew"],
    ["/documents/new", true, null],
    // Ссылка доступа (ADR-0008): без сессии — вход и возврат по той же ссылке.
    ["/share/abc", false, "/sign-in?next=%2Fshare%2Fabc"],
    ["/share/abc", true, null],
    ["/space-invite/abc", false, "/sign-in?next=%2Fspace-invite%2Fabc"],
    ["/space-invite/abc", true, null],
    // Settings of one's own account (ADR-0024): only after sign-in.
    ["/settings", false, "/sign-in?next=%2Fsettings"],
    ["/settings", true, null],
    ["/share", false, null],
    ["/share/abc/extra", false, null],
  ] as const)("%s, cookie: %s → %s", (pathname, hasSession, expected) => {
    expect(getAccessRedirect({ pathname, search: "" }, hasSession)).toBe(
      expected,
    );
  });

  it("next несёт и строку запроса", () => {
    expect(
      getAccessRedirect(
        { pathname: "/documents/new", search: "?draft=0b8f2c1e" },
        false,
      ),
    ).toBe("/sign-in?next=%2Fdocuments%2Fnew%3Fdraft%3D0b8f2c1e");
  });

  // Только голый корень идёт без next: у корня со строкой запроса (вид
  // таблицей, страница, вкладка) есть куда вернуться.
  it("корень со строкой запроса сохраняет next", () => {
    expect(
      getAccessRedirect({ pathname: "/", search: "?view=table&page=2" }, false),
    ).toBe("/sign-in?next=%2F%3Fview%3Dtable%26page%3D2");
  });

  it("вошедший на /sign-in?next=… идёт на /, а не по next", () => {
    expect(
      getAccessRedirect(
        { pathname: "/sign-in", search: "?next=%2Fshare%2Fabc" },
        true,
      ),
    ).toBe("/");
  });
});
