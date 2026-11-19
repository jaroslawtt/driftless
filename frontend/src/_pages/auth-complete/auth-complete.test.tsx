import { act, cleanup, render, screen } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthCompletePage } from "./auth-complete";
import {
  readLastUser,
  writeLastUser,
} from "~/libs/packages/local-copies/local-copies";
import { recordSessionMarker } from "~/libs/packages/offline-snapshots/offline-snapshots";
import { getCurrentUser } from "~/packages/users/api/api";

const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: (): { replace: typeof replace } => ({ replace }),
}));

vi.mock("~/packages/users/api/api", () => ({ getCurrentUser: vi.fn() }));

const marker = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("~/libs/packages/offline-snapshots/offline-snapshots", () => ({
  recordSessionMarker: vi.fn((userId: string): Promise<void> => {
    marker.calls.push(userId);

    return Promise.resolve();
  }),
}));

const hang = vi.hoisted(() => ({ lastUser: false }));

vi.mock("~/libs/packages/local-copies/local-copies", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/libs/packages/local-copies/local-copies")
    >();

  return {
    ...actual,
    writeLastUser: (
      user: Parameters<typeof actual.writeLastUser>[0],
    ): ReturnType<typeof actual.writeLastUser> => {
      return hang.lastUser
        ? new Promise(() => undefined)
        : actual.writeLastUser(user);
    },
  };
});

const renderPage = async (
  searchParams: Record<string, string> = {},
): Promise<void> => {
  render(
    await AuthCompletePage({ searchParams: Promise.resolve(searchParams) }),
  );
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  hang.lastUser = false;
  marker.calls = [];
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: "user-b",
    email: "bob@example.com",
    fullName: "Bob",
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("AuthCompletePage", () => {
  it("writes the new user over the earlier one, records the marker, then goes to next", async () => {
    await writeLastUser({ userId: "user-a", email: "ada@example.com" });

    await renderPage({ next: "/documents/1" });

    expect(screen.getByText("Signing you in…")).toBeTruthy();
    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/documents/1");
    });
    await expect(readLastUser()).resolves.toEqual({
      user: { userId: "user-b", email: "bob@example.com" },
    });
    expect(recordSessionMarker).toHaveBeenCalledWith("user-b");
  });

  it("goes to the root without a next, and drops an unsafe one", async () => {
    await renderPage({ next: "//evil.example" });

    await vi.waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/");
    });
  });

  it("a hanging write does not hold the navigation past its limit", async () => {
    vi.useFakeTimers();
    hang.lastUser = true;

    await renderPage({ next: "/documents/1" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(replace).toHaveBeenCalledWith("/documents/1");
    expect(recordSessionMarker).toHaveBeenCalledWith("user-b");
  });
});
