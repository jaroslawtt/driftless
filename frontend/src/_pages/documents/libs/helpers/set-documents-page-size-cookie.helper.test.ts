import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDocumentsPageSizeCookie } from "./set-documents-page-size-cookie.helper";

const YEAR_IN_SECONDS = 365 * 24 * 60 * 60;

// jsdom keeps no Secure cookie on http://localhost, so the test checks the
// string the code assigns to document.cookie.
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

describe("setDocumentsPageSizeCookie", () => {
  it("the size in digits, Path=/, a year, SameSite=Lax, Secure outside development", () => {
    setDocumentsPageSizeCookie(25);

    expect(getWritten()).toBe(
      `documents-page-size=25; Path=/; Max-Age=${String(YEAR_IN_SECONDS)}; SameSite=Lax; Secure`,
    );
  });

  it("no Secure in development: localhost runs on http", () => {
    vi.stubEnv("NODE_ENV", "development");

    setDocumentsPageSizeCookie(50);

    expect(getWritten()).toBe(
      `documents-page-size=50; Path=/; Max-Age=${String(YEAR_IN_SECONDS)}; SameSite=Lax`,
    );
  });

  it("not httpOnly: client code writes it", () => {
    setDocumentsPageSizeCookie(10);

    expect(getWritten().toLowerCase()).not.toContain("httponly");
  });
});
