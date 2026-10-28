import {
  COLLABORATION_FRAGMENT_NAME,
  decodeCollaborationState,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  getDocumentSchemaVersion,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { AbandonedLocalCopy } from "./abandoned-local-copy";
import { createLocalCopy } from "~/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store";
import { readLocalCopies } from "~/libs/packages/local-copies/local-copies";
import { documentCreateAction } from "~/packages/documents/documents";

// Страница 404 документа с копией вошедшего пользователя (ADR-0014, «Решено
// при согласовании», «Брошенные копии»; тикет offline-resilience/03).

const USER_ID = "user-id";
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const DOCUMENT_KEY = `document:${DOCUMENT_ID}` as const;
const COPY_ID = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => router),
  useParams: vi.fn(() => ({ id: DOCUMENT_ID })),
}));

vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(),
}));

const seedCopy = async (userId = USER_ID): Promise<void> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Plan" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "Typed" }] },
      ],
    }),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  await createLocalCopy({
    userId,
    documentKey: DOCUMENT_KEY,
    pageId: "previous-page",
    base: Y.encodeStateAsUpdate(doc),
    knownClientIds: [doc.clientID],
    schemaVersion: getDocumentSchemaVersion(),
  });
};

const readCopies = (): ReturnType<typeof readLocalCopies> => {
  return readLocalCopies({ userId: USER_ID, documentKey: DOCUMENT_KEY });
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
  vi.mocked(documentCreateAction).mockReset();
  router.push.mockReset();
});

describe("AbandonedLocalCopy", () => {
  it("копии нет — ничего не показывает", async () => {
    await seedCopy("another-user");

    const { container } = render(<AbandonedLocalCopy userId={USER_ID} />);

    // Чтение закончилось: копии другого пользователя на месте, кнопок нет.
    await waitFor(async () => {
      expect(
        await readLocalCopies({
          userId: "another-user",
          documentKey: DOCUMENT_KEY,
        }),
      ).toHaveLength(1);
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("копия есть — Save as a copy создаёт «Copy of Plan» с текстом копии, записи удалены, router.push", async () => {
    await seedCopy();
    vi.mocked(documentCreateAction).mockResolvedValueOnce({
      status: "success",
      data: {
        id: COPY_ID,
        version: 1,
        createdAt: "2026-10-28T00:00:00.000Z",
        updatedAt: "2026-10-28T00:00:00.000Z",
      },
      created: true,
    });
    render(<AbandonedLocalCopy userId={USER_ID} />);

    const save = await screen.findByRole("button", { name: "Save as a copy" });

    expect(
      screen.getByRole("button", { name: "Discard changes" }),
    ).toBeInTheDocument();

    act(() => {
      save.click();
    });

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith(`/documents/${COPY_ID}`);
    });

    const [payload, userId] =
      vi.mocked(documentCreateAction).mock.calls[0] ?? [];
    const doc = new Y.Doc();

    Y.applyUpdate(doc, decodeCollaborationState(payload?.state ?? ""));

    const text = JSON.stringify(
      yXmlFragmentToDocumentContent(
        doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
      ),
    );

    expect(text).toContain("Copy of Plan");
    expect(text).toContain("Typed");
    expect(userId).toBe(USER_ID);
    expect(await readCopies()).toEqual([]);
  });

  it("Discard changes удаляет копию и убирает выбор", async () => {
    await seedCopy();
    render(<AbandonedLocalCopy userId={USER_ID} />);

    const discard = await screen.findByRole("button", {
      name: "Discard changes",
    });

    act(() => {
      discard.click();
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Save as a copy" }),
      ).toBeNull();
    });
    expect(await readCopies()).toEqual([]);
    expect(documentCreateAction).not.toHaveBeenCalled();
  });
});
