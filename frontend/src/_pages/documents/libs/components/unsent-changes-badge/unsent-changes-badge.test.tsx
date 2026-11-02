import { cleanup, render, screen, waitFor } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalChangesProvider } from "../local-changes-provider/local-changes-provider";
import { UnsentChangesBadge } from "./unsent-changes-badge";
import { createLocalCopy } from "~/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store";

// Бейдж «Unsent changes» строки экрана Documents (ADR-0014, решение 9;
// тикет offline-resilience/05).

const USER_ID = "user-id";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const TITLE =
  "Changes made in this browser haven't reached the server yet. Open the document to send them.";

const seedCopy = (documentId = DOCUMENT_ID): Promise<boolean> => {
  return createLocalCopy({
    userId: USER_ID,
    documentKey: `document:${documentId}`,
    pageId: "page-1",
    base: new Uint8Array([0, 0]),
    knownClientIds: [7],
    schemaVersion: "v1",
  });
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("UnsentChangesBadge", () => {
  it("копия документа есть — текст «Unsent changes» и подсказка в title; не фокусируется, не объявляется", async () => {
    await seedCopy();
    render(
      <LocalChangesProvider userId={USER_ID}>
        <UnsentChangesBadge documentId={DOCUMENT_ID} />
      </LocalChangesProvider>,
    );

    const badge = await screen.findByText("Unsent changes");

    expect(badge).toHaveAttribute("title", TITLE);
    expect(badge).not.toHaveAttribute("tabindex");
    expect(badge).not.toHaveAttribute("aria-live");
    expect(badge).not.toHaveAttribute("role");
    // Смысл держит видимый текст, а не цвет: тот же вид, что у «Shared».
    expect(badge).toHaveClass("text-foreground-600");
  });

  it("копия другого документа — бейджа нет", async () => {
    await seedCopy("6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

    const { container } = render(
      <LocalChangesProvider userId={USER_ID}>
        <UnsentChangesBadge documentId={DOCUMENT_ID} />
        <UnsentChangesBadge documentId="6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d" />
      </LocalChangesProvider>,
    );

    await screen.findByText("Unsent changes");

    expect(container.querySelectorAll("[title]")).toHaveLength(1);
  });

  it("на сервере и без провайдера — ничего", async () => {
    await seedCopy();

    expect(
      renderToString(
        <LocalChangesProvider userId={USER_ID}>
          <UnsentChangesBadge documentId={DOCUMENT_ID} />
        </LocalChangesProvider>,
      ),
    ).toBe("");

    const { container } = render(
      <UnsentChangesBadge documentId={DOCUMENT_ID} />,
    );

    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });
});
