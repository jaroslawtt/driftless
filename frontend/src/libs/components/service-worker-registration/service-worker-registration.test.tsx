import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceWorkerRegistration } from "./service-worker-registration";

const state = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));

const register = vi.fn(() => Promise.resolve({}));

beforeEach(() => {
  register.mockClear();
  vi.stubEnv("NODE_ENV", "production");
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ServiceWorkerRegistration", () => {
  it("registers the worker on an ordinary page", () => {
    state.pathname = "/documents/abc";
    render(<ServiceWorkerRegistration />);

    expect(register).toHaveBeenCalledTimes(1);
  });

  it.each(["/sign-in", "/sign-up", "/p", "/p/x", "/p/AAAA-bbbb_cccc"])(
    "does not register on %s",
    (pathname) => {
      state.pathname = pathname;
      render(<ServiceWorkerRegistration />);

      expect(register).not.toHaveBeenCalled();
    },
  );

  it("does not take a longer name for the published prefix", () => {
    state.pathname = "/privacy-policy";
    render(<ServiceWorkerRegistration />);

    expect(register).toHaveBeenCalledTimes(1);
  });
});
