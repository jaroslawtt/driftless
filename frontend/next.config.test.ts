import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

describe("next.config headers", () => {
  // ADR-0024, decision 4: the page of a reset link sends no Referer.
  it("gives /reset-password the header Referrer-Policy: no-referrer", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];

    expect(rules).toContainEqual({
      source: "/reset-password",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    });
  });

  // ADR-0029, decisions 10 and 14: a published page and its pictures.
  describe("published pages", () => {
    const common = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
    ];

    it("gives /p/* the guest headers and Cache-Control: no-store", async () => {
      const rules = (await nextConfig.headers?.()) ?? [];

      expect(rules).toContainEqual({
        source: "/p/:path*",
        headers: [
          ...common,
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Cache-Control", value: "no-store" },
        ],
      });
    });

    it("gives /api/published/* the guest headers and leaves Cache-Control and the CSP to the bridge", async () => {
      const rules = (await nextConfig.headers?.()) ?? [];

      expect(rules).toContainEqual({
        source: "/api/published/:path*",
        headers: common,
      });
    });
  });
});
