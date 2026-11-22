import { describe, expect, it } from "vitest";
import { getRequestRoute, type RequestDescription } from "./get-request-route";

const ORIGIN = "https://app.test";

const describeRequest = (
  overrides: Partial<RequestDescription> = {},
): RequestDescription => ({
  method: "GET",
  url: `${ORIGIN}/`,
  mode: "navigate",
  origin: ORIGIN,
  hasNextActionHeader: false,
  hasRscHeader: false,
  ...overrides,
});

describe("getRequestRoute", () => {
  it.each([
    "/",
    "/documents/abc",
    "/?tab=archived&view=table",
    "/offline-shell",
  ])("answers a navigation to %s from the network, then the shell", (path) => {
    expect(getRequestRoute(describeRequest({ url: `${ORIGIN}${path}` }))).toBe(
      "navigate",
    );
  });

  it("serves Next's static files from the cache", () => {
    expect(
      getRequestRoute(
        describeRequest({
          url: `${ORIGIN}/_next/static/chunks/a.js`,
          mode: "no-cors",
        }),
      ),
    ).toBe("static");
  });

  it.each([
    "/session-expired",
    "/session-expired?next=/",
    "/auth/me",
    "/auth/complete",
    "/auth/complete?next=/documents/1",
    "/api/auth/google/start",
    "/api/auth/google/callback?code=a&state=b",
    "/share/abc",
    "/space-invite/abc",
    "/p",
    "/p/x",
    "/p/Zm9vYmFy?x=1",
    "/api/published/x/attachments/y",
    "/api/notifications/unread-count",
  ])("never handles a navigation to %s", (path) => {
    expect(getRequestRoute(describeRequest({ url: `${ORIGIN}${path}` }))).toBe(
      "ignore",
    );
  });

  it("does not mistake a longer name for an ignored prefix", () => {
    expect(getRequestRoute(describeRequest({ url: `${ORIGIN}/authors` }))).toBe(
      "navigate",
    );
    expect(
      getRequestRoute(describeRequest({ url: `${ORIGIN}/privacy-policy` })),
    ).toBe("navigate");
  });

  it("ignores non-GET requests", () => {
    expect(getRequestRoute(describeRequest({ method: "POST" }))).toBe("ignore");
  });

  it("ignores server actions", () => {
    expect(
      getRequestRoute(describeRequest({ hasNextActionHeader: true })),
    ).toBe("ignore");
  });

  it("ignores RSC requests, by query and by header", () => {
    expect(
      getRequestRoute(describeRequest({ url: `${ORIGIN}/?_rsc=1abc` })),
    ).toBe("ignore");
    expect(getRequestRoute(describeRequest({ hasRscHeader: true }))).toBe(
      "ignore",
    );
  });

  it("ignores another origin and non-navigation, non-static requests", () => {
    expect(
      getRequestRoute(describeRequest({ url: "https://other.test/" })),
    ).toBe("ignore");
    expect(
      getRequestRoute(
        describeRequest({ url: `${ORIGIN}/x.json`, mode: "cors" }),
      ),
    ).toBe("ignore");
  });
});
