import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  getDocumentSchemaVersion,
} from "@shared/index";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
// IDBKeyRange и прочие глобали IndexedDB; база — новая IDBFactory на тест.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { OfflineDocuments } from "./offline-documents";
import {
  createLocalCopyWriter,
  deleteLocalCopiesOfUser,
} from "~/libs/packages/local-copies/local-copies";
import {
  recordSessionMarker,
  saveOfflineSnapshot,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

const USER = "11111111-1111-4111-8111-111111111111";
const GENERATION = "33333333-3333-4333-8333-333333333333";

const idOf = (n: number): string => `2222222${n}-2222-4222-8222-222222222222`;

const seedSession = async (): Promise<void> => {
  document.cookie = `session-expires=${Date.now() + 3_600_000}`;
  await recordSessionMarker(USER);
};

const seedDocument = async (
  n: number,
  overrides: {
    access?: "editor" | "owner" | "viewer";
    archivedAt?: null | string;
    trashedAt?: null | string;
    updatedAt?: string;
  } = {},
): Promise<void> => {
  await saveOfflineSnapshot({
    userId: USER,
    documentId: idOf(n),
    state: new Uint8Array([0]),
    title: `Doc ${n}`,
    excerpt: `Excerpt ${n}`,
    owner: { email: "ada@example.com", fullName: "Ada Lovelace" },
    access: overrides.access ?? "owner",
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-01-02T10:00:00.000Z",
    archivedAt: overrides.archivedAt ?? null,
    trashedAt: overrides.trashedAt ?? null,
    space: null,
    generation: GENERATION,
    knownClientIds: [1],
    schemaVersion: getDocumentSchemaVersion(),
    isOpening: true,
  });
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
  document.cookie = "session-expires=; Max-Age=0";
  vi.restoreAllMocks();
});

describe("OfflineDocuments", () => {
  it("lists the snapshots newest edit first, as plain links", async () => {
    await seedSession();
    await seedDocument(1, { updatedAt: "2026-01-02T10:00:00.000Z" });
    await seedDocument(2, { updatedAt: "2026-01-05T10:00:00.000Z" });
    render(<OfflineDocuments />);

    await screen.findByText("Doc 2");

    const links = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href) => href?.startsWith("/documents/new") !== true);

    expect(links).toEqual([`/documents/${idOf(2)}`, `/documents/${idOf(1)}`]);
    expect(
      screen.getByText("Offline — showing documents saved on this device"),
    ).toBeTruthy();
  });

  it("with a live session and nothing saved, says so and offers New document", async () => {
    await seedSession();
    render(<OfflineDocuments />);

    expect(
      await screen.findByText("No documents on this device yet"),
    ).toBeTruthy();
    expect(
      screen.getByText("Documents you open while connected are saved here."),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "New document" }).getAttribute("href"),
    ).toMatch(/^\/documents\/new\?draft=[0-9a-f-]{36}$/);
  });

  it("with no session marker, asks to open the app online once", async () => {
    render(<OfflineDocuments />);

    expect(
      await screen.findByText("Open the app online once to use it offline"),
    ).toBeTruthy();
  });

  it("draws the initial of the owner's full name on their own document", async () => {
    await seedSession();
    await seedDocument(1, { access: "owner" });

    render(<OfflineDocuments />);

    await screen.findByText("Doc 1");
    expect(screen.getByText("AL")).toBeTruthy();
    expect(screen.queryByText("Y")).toBeNull();
  });

  it("draws ? when the snapshot kept no owner name", async () => {
    await seedSession();
    await saveOfflineSnapshot({
      userId: USER,
      documentId: idOf(1),
      state: new Uint8Array([0]),
      title: "Doc 1",
      excerpt: "",
      owner: null,
      access: "owner",
      createdAt: "2026-01-01T10:00:00.000Z",
      updatedAt: "2026-01-02T10:00:00.000Z",
      archivedAt: null,
      trashedAt: null,
      space: null,
      generation: GENERATION,
      knownClientIds: [1],
      schemaVersion: getDocumentSchemaVersion(),
      isOpening: true,
    });
    render(<OfflineDocuments />);

    await screen.findByText("Doc 1");
    expect(screen.getByText("?")).toBeTruthy();
  });

  it("shows the empty state when the session marker is missing", async () => {
    render(<OfflineDocuments />);

    expect(
      await screen.findByText("Open the app online once to use it offline"),
    ).toBeTruthy();
  });

  it("leaves out a document without a snapshot, a trashed and an archived one", async () => {
    await seedSession();
    await seedDocument(1);
    await seedDocument(2, { trashedAt: "2026-01-03T10:00:00.000Z" });
    await seedDocument(3, { archivedAt: "2026-01-03T10:00:00.000Z" });
    render(<OfflineDocuments />);

    await screen.findByText("Doc 1");

    expect(screen.queryByText("Doc 2")).toBeNull();
    expect(screen.queryByText("Doc 3")).toBeNull();
    expect(screen.queryByText("Doc 4")).toBeNull();
  });

  it("marks a shared document", async () => {
    await seedSession();
    await seedDocument(1, { access: "editor" });
    render(<OfflineDocuments />);

    expect(await screen.findByText("Shared")).toBeTruthy();
  });

  // ADR-0023 and ADR-0024, decision 9 (ticket account/08): no picture is
  // asked for offline, the initials stay, whatever the snapshot held.
  it("draws the owner's initials and asks for no avatar picture", async () => {
    await seedSession();
    await seedDocument(1, { access: "editor" });

    const { container } = render(<OfflineDocuments />);

    expect(await screen.findByText("Doc 1")).toBeTruthy();
    expect(screen.getByText("AL")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  it("marks a document with unsent changes", async () => {
    await seedSession();
    await seedDocument(1);
    await seedDocument(2);
    const copy = new Y.Doc();

    copy.getText("t").insert(0, "a");

    const writer = createLocalCopyWriter({
      key: {
        userId: USER,
        documentKey: `document:${idOf(1)}`,
        pageId: "page",
      },
      document: copy,
      knownClientIds: new Set([1]),
      schemaVersion: getDocumentSchemaVersion(),
      onStateChange: (): void => undefined,
    });

    writer.attach();
    writer.save(null);
    writer.createNow();
    await vi.waitFor(() => {
      expect(writer.isWritten()).toBe(true);
    });
    render(<OfflineDocuments />);

    await screen.findByText("Doc 1");
    await waitFor(() => {
      expect(screen.getAllByText("Unsent changes")).toHaveLength(1);
    });
  });

  it("asks to sign in when the session ended", async () => {
    await seedSession();
    await seedDocument(1);
    document.cookie = "session-expires=; Max-Age=0";
    render(<OfflineDocuments />);

    expect(await screen.findByText("Sign in to continue")).toBeTruthy();
    expect(screen.queryByText("Doc 1")).toBeNull();
  });

  it("renders the same first render whatever IndexedDB holds", async () => {
    const empty = renderToString(<OfflineDocuments />);

    await seedSession();
    await seedDocument(1);

    expect(renderToString(<OfflineDocuments />)).toBe(empty);
  });

  it("draws Import… inert with the offline title", async () => {
    await seedSession();
    await seedDocument(1);
    render(<OfflineDocuments />);

    const button = await screen.findByRole("button", { name: "Import…" });

    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("title", "Not available offline");
  });

  it("enables New document as a plain link to a fresh draft", async () => {
    await seedSession();
    await seedDocument(1);
    render(<OfflineDocuments />);

    const link = await screen.findByRole("link", { name: "New document" });

    expect(link.getAttribute("href")).toMatch(
      /^\/documents\/new\?draft=[0-9a-f-]{36}$/,
    );
  });

  it("lists a draft waiting for creation as Not created yet, even with no snapshot", async () => {
    await seedSession();

    const draftId = "44444444-4444-4444-8444-444444444444";
    const draft = new Y.Doc();

    documentContentToYXmlFragment(
      {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 1 },
            content: [{ type: "text", text: "Trip plan" }],
          },
          { type: "paragraph" },
        ],
      },
      draft.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );

    const writer = createLocalCopyWriter({
      key: { userId: USER, documentKey: `draft:${draftId}`, pageId: "page" },
      document: draft,
      knownClientIds: new Set([draft.clientID]),
      schemaVersion: getDocumentSchemaVersion(),
      onStateChange: (): void => undefined,
    });

    writer.attach();
    writer.save(null);
    void writer.setDraft({
      draftKey: draftId,
      hasUncertainCreate: false,
      draftClientId: draft.clientID,
      pendingCreate: true,
    });
    await vi.waitFor(() => {
      expect(writer.isWritten()).toBe(true);
    });
    render(<OfflineDocuments />);

    const tile = await screen.findByRole("link", { name: "Trip plan" });

    expect(tile.getAttribute("href")).toBe(`/documents/new?draft=${draftId}`);
    expect(screen.getByText("Not created yet")).toBeTruthy();
  });

  // The draft was opened from the user's own space screen (ADR-0020): its
  // copy keeps the place, and the tile's link carries it back, so the draft
  // is created in that space. A copy made before it has no place.
  it("links a waiting draft with its space and folder", async () => {
    await seedSession();

    const draftId = "44444444-4444-4444-8444-444444444444";
    const spaceId = "22222222-2222-4222-8222-222222222222";
    const folderId = "33333333-3333-4333-8333-333333333333";
    const draft = new Y.Doc();
    const writer = createLocalCopyWriter({
      key: { userId: USER, documentKey: `draft:${draftId}`, pageId: "page" },
      document: draft,
      knownClientIds: new Set([draft.clientID]),
      schemaVersion: getDocumentSchemaVersion(),
      onStateChange: (): void => undefined,
    });

    writer.attach();
    writer.save(null);
    void writer.setDraft({
      draftKey: draftId,
      hasUncertainCreate: false,
      draftClientId: draft.clientID,
      pendingCreate: true,
      place: { spaceId, folderId },
    });
    await vi.waitFor(() => {
      expect(writer.isWritten()).toBe(true);
    });
    render(<OfflineDocuments />);

    const tile = await screen.findByRole("link", { name: "Untitled" });

    expect(tile.getAttribute("href")).toBe(
      `/documents/new?draft=${draftId}&space=${spaceId}&folder=${folderId}`,
    );
  });

  it("does not list a draft that is not waiting for creation", async () => {
    await seedSession();
    await seedDocument(1);

    const draft = new Y.Doc();
    const writer = createLocalCopyWriter({
      key: {
        userId: USER,
        documentKey: "draft:55555555-5555-4555-8555-555555555555",
        pageId: "page",
      },
      document: draft,
      knownClientIds: new Set([draft.clientID]),
      schemaVersion: getDocumentSchemaVersion(),
      onStateChange: (): void => undefined,
    });

    writer.attach();
    writer.save(null);
    void writer.setDraft({
      draftKey: "55555555-5555-4555-8555-555555555555",
      hasUncertainCreate: true,
      draftClientId: draft.clientID,
    });
    await vi.waitFor(() => {
      expect(writer.isWritten()).toBe(true);
    });
    render(<OfflineDocuments />);
    await screen.findByText("Doc 1");

    expect(screen.queryByText("Not created yet")).toBeNull();
  });

  it("reloads when the network returns", async () => {
    await seedSession();
    const reload = vi.fn();

    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      reload,
    });
    render(<OfflineDocuments />);
    window.dispatchEvent(new Event("online"));

    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("draws nothing of the user once they sign out in another tab", async () => {
    await seedSession();
    await seedDocument(1);
    render(<OfflineDocuments />);
    await screen.findByText("Doc 1", undefined, { timeout: 5000 });
    await deleteLocalCopiesOfUser(USER);

    await waitFor(
      () => {
        expect(screen.queryByText("Doc 1")).toBeNull();
      },
      { timeout: 5000 },
    );
    expect(
      await screen.findByText(
        "Open the app online once to use it offline",
        undefined,
        { timeout: 5000 },
      ),
    ).toBeTruthy();
  });
});
