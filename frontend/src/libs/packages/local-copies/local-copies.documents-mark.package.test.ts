import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { announceLocalCopiesChanged } from "./libs/packages/local-copy-notice/local-copy-notice";
import { createLocalCopy } from "./libs/packages/local-copy-store/local-copy-store";
import { type LocalCopyKey } from "./libs/types/types";
import {
  createLocalCopyWriter,
  deleteLocalCopiesOfUser,
  listenForLocalCopyChanges,
  readDocumentIdsWithLocalCopies,
} from "./local-copies.package";
import {
  CREATE_DELAY,
  createWriter,
  DOCUMENT_KEY,
  flush,
  read,
  readPages,
  USER_ID,
  writers,
  setUpWriterTestEnvironment,
} from "./local-copies.test-helpers";

setUpWriterTestEnvironment();

// Экран Documents (ADR-0014, решение 9; тикет offline-resilience/05):
// документы пользователя с записями и сообщение `changed`, по которому он
// читает их снова.
describe("local-copies: пометка на экране Documents", () => {
  const OTHER_USER_ID = "user-b";
  const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
  const SECOND_DOCUMENT_ID = "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const DRAFT_KEY = "draft:5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d";

  const seedFor = (
    userId: string,
    pageId: string,
    documentKey: LocalCopyKey["documentKey"],
  ): Promise<boolean> => {
    return createLocalCopy({
      userId,
      documentKey,
      pageId,
      base: new Uint8Array([0, 0]),
      knownClientIds: [7],
      schemaVersion: "v1",
    });
  };

  // Слушатели и каналы «другой вкладки» снимаются после теста, даже если
  // он упал.
  const teardowns: (() => void)[] = [];

  afterEach(() => {
    for (const teardown of teardowns.splice(0)) {
      teardown();
    }
  });

  // Слушатели этой вкладки и сообщения, которые слышит другая вкладка.
  const listen = (
    userId = USER_ID,
  ): {
    changes: () => number;
    signOuts: () => number;
    otherTab: unknown[];
    stop: () => void;
  } => {
    let changes = 0;
    let signOuts = 0;
    const otherTab: unknown[] = [];
    const channel = new BroadcastChannel("driftless-local-copies");

    channel.onmessage = (event: MessageEvent<unknown>): void => {
      otherTab.push(event.data);
    };

    const stopListening = listenForLocalCopyChanges({
      userId,
      onChanged: () => {
        changes += 1;
      },
      onSignedOut: () => {
        signOuts += 1;
      },
    });

    const stop = (): void => {
      stopListening();
      channel.close();
    };

    teardowns.push(stop);

    return {
      changes: (): number => changes,
      signOuts: (): number => signOuts,
      otherTab,
      stop,
    };
  };

  const CHANGED = { type: "changed", userId: USER_ID };

  it("readDocumentIdsWithLocalCopies: id документов этого пользователя, по одному на документ; черновики и чужие — нет", async () => {
    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toEqual(new Set());

    await seedFor(USER_ID, "page-1", `document:${DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-2", `document:${DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-3", `document:${SECOND_DOCUMENT_ID}`);
    await seedFor(USER_ID, "page-4", DRAFT_KEY);
    await seedFor(OTHER_USER_ID, "page-5", "document:other-document");

    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toEqual(
      new Set([DOCUMENT_ID, SECOND_DOCUMENT_ID]),
    );
    expect(await readDocumentIdsWithLocalCopies(OTHER_USER_ID)).toEqual(
      new Set(["other-document"]),
    );
  });

  it("readDocumentIdsWithLocalCopies: без IndexedDB — null, без исключений", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", undefined);

    expect(await readDocumentIdsWithLocalCopies(USER_ID)).toBeNull();
  });

  it("changed: запись заведена и снята — слышат эта вкладка и другие; дописывание обновлений — нет", async () => {
    const heard = listen();
    const writer = createWriter("page-1");

    writer.save(null);
    writer.createNow();
    await flush();

    expect(heard.changes()).toBe(1);

    writer.save(new Uint8Array([0, 0]));
    writer.save(new Uint8Array([0, 0]));
    await flush();

    expect(heard.changes()).toBe(1);

    writer.remove();
    await flush();

    expect(heard.changes()).toBe(2);
    // Сообщения приходят по порядку: второе — от remove, дописывания не
    // сообщали.
    await vi.waitFor(() => {
      expect(heard.otherTab).toEqual([CHANGED, CHANGED]);
    });
  });

  it("changed: запись, снятая до своей секунды, ничего не сообщает", async () => {
    const heard = listen();
    const writer = createWriter("page-1");

    writer.save(new Uint8Array([0, 0]));
    writer.remove();
    await vi.advanceTimersByTimeAsync(CREATE_DELAY);
    await flush();

    expect(heard.changes()).toBe(0);
    expect(await readPages()).toEqual([]);
  });

  it("changed: страница перехватила запись (adopt) — сообщает ровно один раз", async () => {
    // Запись другой страницы лежит в store без писателя: перехватчику
    // некому переписать её через onTaken, так что единственное `changed` —
    // от самого adopt.
    await seedFor(USER_ID, "page-1", DOCUMENT_KEY);

    const [taken] = await read();
    const heard = listen();
    const second = createWriter("page-2");

    second.adopt({ applied: taken === undefined ? [] : [taken], rejected: [] });
    await flush();
    // Дождаться сообщения по каналу и убедиться, что за ним ничего нет:
    // маркер идёт тем же каналом позже любого лишнего `changed`.
    announceLocalCopiesChanged(OTHER_USER_ID);
    await vi.waitFor(() => {
      expect(heard.otherTab).toContainEqual({
        type: "changed",
        userId: OTHER_USER_ID,
      });
    });

    expect(heard.changes()).toBe(1);
    // Среди сообщений канала есть и `taken` от adopt; считаем `changed`.
    expect(
      heard.otherTab.filter(
        (message) =>
          typeof message === "object" &&
          message !== null &&
          "type" in message &&
          message.type === "changed",
      ),
    ).toEqual([CHANGED, { type: "changed", userId: OTHER_USER_ID }]);
    expect(await readPages()).toEqual(["page-2"]);
  });

  it("changed: черновик не сообщает; перенос записи под document:<id> — сообщает", async () => {
    const heard = listen();
    const writer = createLocalCopyWriter({
      key: { userId: USER_ID, documentKey: DRAFT_KEY, pageId: "page-1" },
      document: new Y.Doc(),
      knownClientIds: new Set([7]),
      schemaVersion: "v1",
      onStateChange: () => undefined,
    });

    writer.attach();
    writers.push(writer);
    await writer.setDraft({
      draftKey: "5c3a7b9e-1d2f-4a6b-8c0d-2e4f6a8b0c1d",
      hasUncertainCreate: true,
      draftClientId: 7,
    });
    await flush();

    expect(heard.changes()).toBe(0);

    writer.moveTo(DOCUMENT_KEY);
    await flush();

    expect(heard.changes()).toBe(1);
    expect(await readPages()).toEqual(["page-1"]);
    await vi.waitFor(() => {
      expect(heard.otherTab).toEqual([CHANGED]);
    });
  });

  it("сообщения другой вкладки: changed и signed-out своего пользователя слышны, другого — нет; после stop — ничего", async () => {
    const heard = listen();
    const otherTab = new BroadcastChannel("driftless-local-copies");

    teardowns.push(() => {
      otherTab.close();
    });
    otherTab.postMessage({ type: "changed", userId: OTHER_USER_ID });
    otherTab.postMessage({ type: "signed-out", userId: OTHER_USER_ID });
    otherTab.postMessage({ type: "changed", userId: USER_ID });
    await vi.waitFor(() => {
      expect(heard.changes()).toBe(1);
    });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await vi.waitFor(() => {
      expect(heard.signOuts()).toBe(1);
    });

    expect(heard.changes()).toBe(1);

    heard.stop();
    otherTab.postMessage({ type: "changed", userId: USER_ID });
    otherTab.postMessage({ type: "signed-out", userId: USER_ID });
    await flush();

    expect(heard.changes()).toBe(1);
    expect(heard.signOuts()).toBe(1);
  });

  it("Sign out в этой вкладке: слушатель этого пользователя слышит signed-out", async () => {
    const heard = listen();
    const other = listen(OTHER_USER_ID);

    expect(await deleteLocalCopiesOfUser(USER_ID)).toBe(true);
    expect(heard.signOuts()).toBe(1);
    expect(other.signOuts()).toBe(0);
  });
});
