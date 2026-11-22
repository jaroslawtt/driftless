import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const ORIGIN = "http://localhost:3000";

const getLocation = (path: string, cookie?: string): null | string => {
  const request = new NextRequest(
    `${ORIGIN}${path}`,
    cookie === undefined ? {} : { headers: { cookie } },
  );

  return proxy(request).headers.get("location");
};

describe("proxy", () => {
  it("без сессии уводит на вход с путём и строкой запроса в next", () => {
    expect(getLocation("/share/abc?x=1")).toBe(
      `${ORIGIN}/sign-in?next=%2Fshare%2Fabc%3Fx%3D1`,
    );
  });

  it("с cookie сессии пропускает ссылку дальше", () => {
    expect(getLocation("/share/abc", "session=token")).toBeNull();
  });

  it("вошедшего со страницы входа уводит на главную, next не читая", () => {
    expect(getLocation("/sign-in?next=%2Fshare%2Fabc", "session=token")).toBe(
      `${ORIGIN}/`,
    );
  });

  // ADR-0024, decision 4: "Forgot password?" is for a signed-out visitor;
  // a reset link opens in any browser, someone signed in there or not.
  it("lets a signed-out visitor reach the reset pages and keeps a signed-in one off the request page only", () => {
    expect(getLocation("/forgot-password")).toBeNull();
    expect(getLocation("/reset-password")).toBeNull();
    expect(getLocation("/forgot-password", "session=token")).toBe(`${ORIGIN}/`);
    expect(getLocation("/reset-password", "session=token")).toBeNull();
  });

  // ADR-0025, decision 3: the print page of a document is for the signed-in.
  it("уводит без сессии со страницы печати документа и пускает с сессией", () => {
    const path = "/documents/0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d/print";

    expect(getLocation(path)).toBe(
      `${ORIGIN}/sign-in?next=${encodeURIComponent(path)}`,
    );
    expect(getLocation(path, "session=token")).toBeNull();
  });

  // ADR-0029, decisions 4 and 14: a published page and its picture bridge are
  // open to everyone, a guest and a signed-in user alike: no redirect either
  // way.
  it("lets a guest and a signed-in user reach a published page and its pictures", () => {
    const token = "A".repeat(43);
    const picture = `/api/published/${token}/attachments/3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b`;

    for (const path of [`/p/${token}`, picture]) {
      expect(getLocation(path)).toBeNull();
      expect(getLocation(path, "session=token")).toBeNull();
    }
  });

  // ADR-0022, decision 2: the proxy clones a request body and cuts it at
  // 10 MB, so the attachment route handlers must stay outside the matcher.
  // Next anchors a matcher entry; so does this check.
  describe("matcher", () => {
    const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
    const ATTACHMENT_ID = "3f1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
    const matcher = new RegExp(`^${config.matcher[0]}$`, "u");

    it("does not run for the attachment upload and download paths", () => {
      expect(matcher.test(`/api/documents/${DOCUMENT_ID}/attachments`)).toBe(
        false,
      );
      expect(
        matcher.test(
          `/api/documents/${DOCUMENT_ID}/attachments/${ATTACHMENT_ID}`,
        ),
      ).toBe(false);
    });

    // ADR-0024, decision 9: the avatar's route handler checks the session
    // itself, like the attachments'.
    it("does not run for the avatar route", () => {
      expect(matcher.test(`/api/users/${DOCUMENT_ID}/avatar`)).toBe(false);
      expect(matcher.test(`/api/users/${DOCUMENT_ID}/avatarx`)).toBe(true);
    });

    it("does not run for the service worker, the manifest and the icons", () => {
      expect(matcher.test("/sw.js")).toBe(false);
      expect(matcher.test("/manifest.webmanifest")).toBe(false);
      expect(matcher.test("/icon-192.png")).toBe(false);
      expect(matcher.test("/apple-touch-icon.png")).toBe(false);
    });

    it("runs for a page that only has the worker's name inside", () => {
      expect(matcher.test("/sw.json")).toBe(true);
      expect(matcher.test("/documents/sw.js")).toBe(true);
    });

    // ADR-0025, decision 8: the export is a GET with no body, so it may pass
    // the proxy; its handler checks the session itself.
    it("still runs for the export route handler, a GET with no body", () => {
      expect(matcher.test(`/api/documents/${DOCUMENT_ID}/export`)).toBe(true);
    });

    it("still runs for the pages", () => {
      expect(matcher.test(`/documents/${DOCUMENT_ID}`)).toBe(true);
      expect(matcher.test("/")).toBe(true);
      expect(matcher.test("/api/notifications/unread-count")).toBe(true);
    });
  });
});
