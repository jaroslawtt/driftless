import { describe, expect, it } from "vitest";
import { APP_ROUTE_ACCESS, AppRoute } from "./app-route.enum";

describe("APP_ROUTE_ACCESS", () => {
  // ADR-0029, decision 4: a published page is open to everyone, so it must
  // never be guarded.
  it("does not list the published page", () => {
    expect(AppRoute.PUBLISHED).toBe("/p/:token");
    expect(Object.keys(APP_ROUTE_ACCESS)).not.toContain(AppRoute.PUBLISHED);
  });
});
