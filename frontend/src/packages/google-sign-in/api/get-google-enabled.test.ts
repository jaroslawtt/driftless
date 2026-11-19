import { afterEach, describe, expect, it, vi } from "vitest";
import { getGoogleEnabled } from "./get-google-enabled";

const stubFetch = (status: number, body: unknown): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json(body, { status }))),
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getGoogleEnabled", () => {
  it("is the backend's answer", async () => {
    stubFetch(200, { enabled: true });

    await expect(getGoogleEnabled()).resolves.toBe(true);

    stubFetch(200, { enabled: false });

    await expect(getGoogleEnabled()).resolves.toBe(false);
  });

  it("is off when the request fails or the answer is off the schema", async () => {
    stubFetch(500, { message: "boom" });

    await expect(getGoogleEnabled()).resolves.toBe(false);

    stubFetch(200, { enabled: "yes" });

    await expect(getGoogleEnabled()).resolves.toBe(false);

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("down"))),
    );

    await expect(getGoogleEnabled()).resolves.toBe(false);
  });
});
