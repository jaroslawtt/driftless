import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentAccessValue,
  documentContentValidationSchema,
  getDocumentExcerpt,
  getDocumentSchemaVersion,
  getDocumentTitle,
  repairDocumentContent,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { type RefObject, useEffect, useRef } from "react";
import { type Doc, encodeStateAsUpdate } from "yjs";
import {
  type CollaborationConnectionState,
  type OfflineDocumentInfo,
} from "../types/types";
import { readDocumentIdsWithLocalCopies } from "~/libs/packages/local-copies/local-copies";
import {
  createOfflineSnapshotWriter,
  isOfflineStorageAvailable,
  removeOfflineSnapshot,
  requestPersistentStorage,
  saveOfflineSnapshot,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

type OfflineSnapshotHookOptions = {
  userId: string;
  // null on a draft before its first edit created the document.
  documentId: null | string;
  access: DocumentAccessValue;
  isTrashed: boolean;
  isArchived: boolean;
  yDocument: Doc;
  knownClientIds: RefObject<Set<number>>;
  generation: RefObject<{ current: null | string }>;
  // Null on a draft: the page then knows only the user and the time.
  info: null | OfflineDocumentInfo;
  connection: Pick<CollaborationConnectionState, "isSynced" | "status">;
  // The page opened from a snapshot with no network: it writes none, since
  // nothing was synced (ADR-0023, decision 6); the snapshot stays as it was.
  isDisabled?: boolean;
};

// The statuses that say the server no longer gives this user the document:
// 4403 (access removed), 4404 (gone) and a ticket refused with 404
// ("unavailable"). The snapshot goes (ADR-0023, decision 2).
const GONE_STATUSES: readonly CollaborationConnectionState["status"][] = [
  "access-revoked",
  "deleted",
  "unavailable",
];

// Once the status is one of these, or the session ended here or elsewhere
// (session-changed, signed-out), nothing more is collected or saved.
const STOP_STATUSES: readonly CollaborationConnectionState["status"][] = [
  ...GONE_STATUSES,
  "session-changed",
  "signed-out",
];

// Keeps the page's offline snapshot (ADR-0023, decisions 2 and 6): written
// at the first sync, then at most once per OfflineSnapshotRule.WRITE_INTERVAL
// while the Y.Doc changes, and when the page is hidden or left. Never blocks
// the editor: the write runs after the event that asked for it, every
// failure is the store's console.warn. A document in Trash is not written
// (its Y.Doc is not filled, the page is the static text).
const useOfflineSnapshot = ({
  userId,
  documentId,
  access,
  isTrashed,
  isArchived,
  yDocument,
  knownClientIds,
  generation,
  info,
  connection: { isSynced, status },
  isDisabled = false,
}: OfflineSnapshotHookOptions): void => {
  // The latest values, read at the time of a write without restarting it.
  const latest = useRef({ info, isArchived, access });

  useEffect(() => {
    latest.current = { info, isArchived, access };
  });

  // The running writer, so the final status can stop it, and whether it did:
  // a writer is never made after that.
  const writerRef = useRef<null | Pick<
    ReturnType<typeof createOfflineSnapshotWriter>,
    "stop"
  >>(null);
  const isStopped = useRef(false);

  useEffect(() => {
    if (
      isDisabled ||
      isStopped.current ||
      documentId === null ||
      isTrashed ||
      !isSynced ||
      !isOfflineStorageAvailable()
    ) {
      return;
    }

    const writer = createOfflineSnapshotWriter({
      collect: () => {
        const {
          info: pageInfo,
          isArchived: archived,
          ...rest
        } = latest.current;
        const now = new Date().toISOString();
        const parsed = documentContentValidationSchema.safeParse(
          repairDocumentContent(
            yXmlFragmentToDocumentContent(
              yDocument.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
            ),
          ),
        );
        const content = parsed.success
          ? sanitizeDocumentContent(parsed.data)
          : null;

        return {
          userId,
          documentId,
          state: encodeStateAsUpdate(yDocument),
          title:
            content === null
              ? (pageInfo?.title ?? "Untitled")
              : getDocumentTitle({
                  content,
                  fallback: pageInfo?.title ?? "Untitled",
                }),
          excerpt: content === null ? "" : getDocumentExcerpt(content),
          owner: pageInfo?.owner ?? null,
          access: rest.access,
          createdAt: pageInfo?.createdAt ?? now,
          updatedAt: pageInfo?.updatedAt ?? now,
          archivedAt: archived ? (pageInfo?.archivedAt ?? now) : null,
          trashedAt: null,
          space: pageInfo?.space ?? null,
          generation: generation.current?.current ?? null,
          knownClientIds: [...(knownClientIds.current ?? [])],
          schemaVersion: getDocumentSchemaVersion(),
        };
      },
      save: (input) =>
        saveOfflineSnapshot(input, {
          getProtectedIds: () => readDocumentIdsWithLocalCopies(userId),
        }),
      onFirstWritten: () => {
        void requestPersistentStorage(userId);
      },
    });
    const onUpdate = (): void => {
      writer.schedule();
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") {
        writer.flush();
      }
    };
    const onPageHide = (): void => {
      writer.flush();
    };

    writerRef.current = writer;
    writer.open();
    yDocument.on("update", onUpdate);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return (): void => {
      yDocument.off("update", onUpdate);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      // The page is left: what is pending goes now (the collection runs
      // before the first await), then nothing more is written.
      writer.flush();
      writer.dispose();

      if (writerRef.current === writer) {
        writerRef.current = null;
      }
    };
  }, [
    documentId,
    isDisabled,
    isSynced,
    isTrashed,
    userId,
    yDocument,
    knownClientIds,
    generation,
  ]);

  useEffect(() => {
    if (!STOP_STATUSES.includes(status)) {
      return;
    }

    isStopped.current = true;

    // The write in flight ends first: a deletion that ran under it would be
    // undone when it lands. A session that ended keeps nothing of this
    // page's snapshot either; the other snapshots go with Sign out.
    const isRemoved = GONE_STATUSES.includes(status) || status === "signed-out";
    const stopped = writerRef.current?.stop() ?? Promise.resolve();

    if (documentId !== null && isRemoved) {
      void stopped.then(() => removeOfflineSnapshot(userId, documentId));
    }
  }, [documentId, status, userId]);
};

export { useOfflineSnapshot };
