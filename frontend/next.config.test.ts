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
});
