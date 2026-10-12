import { act, render } from "@testing-library/react";
import { type FC, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Awareness } from "y-protocols/awareness";
import {
  DocumentSaveProvider,
  useDocumentSave,
} from "./document-save-provider";

// Присутствие страницы (тикет collaboration/04): одно Awareness на страницу,
// уничтожается вместе с ней.

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

const USER = { id: "user-id", name: "Ada Lovelace" };

// y-protocols' Awareness checks its states every outdatedTimeout / 10.
const AWARENESS_CHECK_INTERVAL = 3000;

const seen: (Awareness | null)[] = [];

const Probe: FC = () => {
  seen.push(useDocumentSave().presence?.awareness ?? null);

  return null;
};

afterEach(() => {
  seen.length = 0;
  vi.restoreAllMocks();
});

describe("DocumentSaveProvider: присутствие", () => {
  it("в StrictMode создаётся одно Awareness: лишнего таймера проверки нет", () => {
    const setInterval = vi.spyOn(globalThis, "setInterval");
    const { unmount } = render(
      <StrictMode>
        <DocumentSaveProvider document={null} access="owner" user={USER}>
          <Probe />
        </DocumentSaveProvider>
      </StrictMode>,
    );
    const checks = setInterval.mock.calls.filter(
      ([, delay]) => delay === AWARENESS_CHECK_INTERVAL,
    );

    expect(checks).toHaveLength(1);
    expect(new Set(seen).size).toBe(1);
    unmount();
  });

  it("уходит со страницей: после размонтирования Awareness уничтожено", async () => {
    const { unmount } = render(
      <DocumentSaveProvider document={null} access="owner" user={USER}>
        <Probe />
      </DocumentSaveProvider>,
    );
    const awareness = seen.at(-1);
    let isDestroyed = false;

    awareness?.on("destroy", () => {
      isDestroyed = true;
    });

    expect(awareness?.getLocalState()).not.toBeNull();

    unmount();
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(isDestroyed).toBe(true);
    expect(awareness?.getLocalState()).toBeNull();
  });
});
