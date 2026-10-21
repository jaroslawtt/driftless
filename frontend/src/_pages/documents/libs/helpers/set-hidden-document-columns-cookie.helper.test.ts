import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHiddenDocumentColumnsCookie } from "./set-hidden-document-columns-cookie.helper";

const YEAR_IN_SECONDS = 365 * 24 * 60 * 60;

// jsdom не хранит cookie с Secure на http://localhost, поэтому проверяется
// строка, которую код присваивает document.cookie.
let cookieSetter = vi.fn<(value: string) => void>();

beforeEach(() => {
  cookieSetter = vi.fn<(value: string) => void>();
  vi.spyOn(document, "cookie", "set").mockImplementation(cookieSetter);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const getWritten = (): string => {
  expect(cookieSetter).toHaveBeenCalledTimes(1);

  return String(cookieSetter.mock.calls[0]?.[0]);
};

describe("setHiddenDocumentColumnsCookie (document-filters/05)", () => {
  it("имена через запятую (закодированы), Path=/, SameSite=Lax, Max-Age год, Secure вне development", () => {
    setHiddenDocumentColumnsCookie(["versions", "created"]);

    expect(getWritten()).toBe(
      `documents-hidden-columns=versions%2Ccreated; Path=/; Max-Age=${String(YEAR_IN_SECONDS)}; SameSite=Lax; Secure`,
    );
  });

  it("пустой список — пустое значение: ничего не скрыто", () => {
    setHiddenDocumentColumnsCookie([]);

    expect(getWritten()).toMatch(/^documents-hidden-columns=; Path=\/;/);
  });

  it("в development без Secure: localhost ходит по http", () => {
    vi.stubEnv("NODE_ENV", "development");

    setHiddenDocumentColumnsCookie(["created"]);

    expect(getWritten()).toBe(
      `documents-hidden-columns=created; Path=/; Max-Age=${String(YEAR_IN_SECONDS)}; SameSite=Lax`,
    );
  });

  it("в production — Secure", () => {
    vi.stubEnv("NODE_ENV", "production");

    setHiddenDocumentColumnsCookie(["created"]);

    expect(getWritten()).toMatch(/; Secure$/);
  });

  it("не httpOnly: его пишет клиентский код", () => {
    setHiddenDocumentColumnsCookie(["created"]);

    expect(getWritten().toLowerCase()).not.toContain("httponly");
  });
});
