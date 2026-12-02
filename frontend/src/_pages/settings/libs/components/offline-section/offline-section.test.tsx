import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
// IDBKeyRange and the other IndexedDB globals; a new IDBFactory per test.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineSection } from "./offline-section";
import {
  listOfflineSnapshots,
  readOfflineAvailable,
  saveOfflineSnapshot,
  writeOfflineAvailable,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

// "Make available offline" (ADR-0023, decision 3; ticket offline-first/03),
// moved from the user menu to the Offline card of /settings: the same
// package calls, the same per-browser flag, turning it off erases this
// user's snapshots only.

vi.mock(
  "~/libs/packages/offline-snapshots/offline-snapshots",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/libs/packages/offline-snapshots/offline-snapshots")
      >();

    return {
      ...actual,
      readOfflineAvailable: vi.fn(actual.readOfflineAvailable),
      writeOfflineAvailable: vi.fn(actual.writeOfflineAvailable),
    };
  },
);

const USER_ID = "user-a";
const OTHER_USER_ID = "user-b";

const snapshot = (userId: string, documentId: string) => ({
  userId,
  documentId,
  state: new Uint8Array(10),
  title: "T",
  excerpt: "",
  owner: null,
  access: "owner" as const,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  archivedAt: null,
  trashedAt: null,
  space: null,
  generation: null,
  knownClientIds: [],
  schemaVersion: "v1",
  isOpening: true,
});

const read = (userId: string) => {
  return listOfflineSnapshots(userId, { cookieHeader: "" });
};

const getSwitch = (): HTMLElement => {
  return screen.getByRole("switch", { name: "Make available offline" });
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.mocked(readOfflineAvailable).mockClear();
  vi.mocked(writeOfflineAvailable).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OfflineSection", () => {
  it("is a card named Offline with the switch, on by default, and a hint", async () => {
    render(<OfflineSection userId={USER_ID} />);

    expect(screen.getByRole("region", { name: "Offline" })).toBeVisible();
    expect(screen.getByText("On this device.")).toBeVisible();
    expect(getSwitch()).toHaveAccessibleDescription(
      "Keep the documents you open in this browser so you can read them without a connection.",
    );
    await waitFor(() => {
      expect(getSwitch()).toBeEnabled();
    });
    expect(readOfflineAvailable).toHaveBeenCalledWith(USER_ID);
    expect(getSwitch()).toBeChecked();
  });

  it("is off and disabled until the stored answer is read", async () => {
    let answer: (isAvailable: boolean) => void = () => undefined;

    vi.mocked(readOfflineAvailable).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<OfflineSection userId={USER_ID} />);

    expect(getSwitch()).toBeDisabled();
    expect(getSwitch()).not.toBeChecked();
    fireEvent.click(getSwitch());
    expect(writeOfflineAvailable).not.toHaveBeenCalled();

    act(() => {
      answer(false);
    });

    await waitFor(() => {
      expect(getSwitch()).toBeEnabled();
    });
    expect(getSwitch()).not.toBeChecked();
  });

  it("turning it off writes the flag and erases this user's snapshots only", async () => {
    await saveOfflineSnapshot(snapshot(USER_ID, "d1"));
    await saveOfflineSnapshot(snapshot(OTHER_USER_ID, "d2"));
    render(<OfflineSection userId={USER_ID} />);
    await waitFor(() => {
      expect(getSwitch()).toBeEnabled();
    });

    fireEvent.click(getSwitch());

    expect(writeOfflineAvailable).toHaveBeenCalledWith(USER_ID, false);
    await waitFor(() => {
      expect(getSwitch()).not.toBeChecked();
    });
    expect(await readOfflineAvailable(USER_ID)).toBe(false);
    expect(await read(USER_ID)).toEqual([]);
    expect(await read(OTHER_USER_ID)).toHaveLength(1);
  });

  it("shows the stored answer and turning it back on stores true", async () => {
    await writeOfflineAvailable(USER_ID, false);
    vi.mocked(writeOfflineAvailable).mockClear();
    render(<OfflineSection userId={USER_ID} />);

    await waitFor(() => {
      expect(getSwitch()).toBeEnabled();
    });
    expect(getSwitch()).not.toBeChecked();
    fireEvent.click(getSwitch());

    expect(writeOfflineAvailable).toHaveBeenCalledWith(USER_ID, true);
    await waitFor(() => {
      expect(getSwitch()).toBeChecked();
    });
    expect(await readOfflineAvailable(USER_ID)).toBe(true);
  });

  it("a write that is not stored leaves the switch as it was", async () => {
    render(<OfflineSection userId={USER_ID} />);
    await waitFor(() => {
      expect(getSwitch()).toBeEnabled();
    });
    vi.mocked(writeOfflineAvailable).mockResolvedValueOnce(false);

    fireEvent.click(getSwitch());

    await waitFor(() => {
      expect(writeOfflineAvailable).toHaveBeenCalledOnce();
    });
    expect(getSwitch()).toBeChecked();
  });

  it("is off and disabled, with a hint that says why, when this browser cannot store copies", () => {
    vi.stubGlobal("indexedDB", undefined);
    render(<OfflineSection userId={USER_ID} />);

    expect(getSwitch()).toBeDisabled();
    expect(getSwitch()).not.toBeChecked();
    expect(getSwitch()).toHaveAccessibleDescription(
      "This browser can't keep documents for reading without a connection.",
    );
    fireEvent.click(getSwitch());
    expect(writeOfflineAvailable).not.toHaveBeenCalled();
  });
});
