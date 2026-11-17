"use client";
import { getDocumentSchemaVersion } from "@shared/index";
import { useParams } from "next/navigation";
import { type FC, useCallback, useEffect, useRef, useState } from "react";
import { Doc } from "yjs";
import { LOCAL_COPIES_READ_TIMEOUT } from "../../constants/constants";
import { createDraftKey } from "../../helpers/helpers";
import { useSaveAsCopy } from "../../hooks/hooks";
import { type DocumentCopyStatus } from "../../types/types";
import { Button } from "~/libs/components/ui/ui";
import { settleWithin } from "~/libs/helpers/helpers";
import {
  createLocalCopyWriter,
  isLocalCopyStorageAvailable,
  type LocalCopyWriter,
  readLocalCopies,
} from "~/libs/packages/local-copies/local-copies";
import { removeOfflineSnapshot } from "~/libs/packages/offline-snapshots/offline-snapshots";

type Properties = {
  // The signed-in user: only their copies are read, and the copy becomes
  // their document.
  userId: string;
};

const COPY_MESSAGE = {
  idle: "",
  saving: "Saving a copy…",
  error: "Couldn't save the copy",
  refused: "This copy can't be saved.",
  "session-changed": "You're signed in as another user now.",
} as const satisfies Record<DocumentCopyStatus, string>;

// A document that answers 404 when it is opened again — deleted, or the
// user's access removed before the page could connect — may have left a
// local copy of the user's unsaved changes in this browser (ADR-0014,
// «Решено при согласовании», abandoned copies). The 404 page finds it by
// the document's id in the address and offers Save as a copy (a new
// document of the user, opened at once) and Discard changes. It reads
// the copy only (writer.keep): nothing is applied or written. Nothing
// shows without a copy, without IndexedDB, or when the read takes longer
// than LOCAL_COPIES_READ_TIMEOUT.
const AbandonedLocalCopy: FC<Properties> = ({ userId }) => {
  const params = useParams<{ id?: string }>();
  const documentId = typeof params.id === "string" ? params.id : null;
  const [pageId] = useState(createDraftKey);
  const writer = useRef<LocalCopyWriter | null>(null);
  const [hasCopy, setHasCopy] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const getWriter = useCallback((): LocalCopyWriter | null => {
    return writer.current;
  }, []);
  const { copyStatus, saveAsCopy } = useSaveAsCopy({ userId, getWriter });

  // The server answered 404 for this id (gone, or the user's access was
  // removed): the offline snapshot of it goes (ADR-0023, decision 2). The
  // local copy is another matter, below.
  useEffect(() => {
    if (documentId !== null) {
      void removeOfflineSnapshot(userId, documentId);
    }
  }, [userId, documentId]);

  useEffect(() => {
    if (documentId === null || !isLocalCopyStorageAvailable()) {
      return;
    }

    let isCancelled = false;
    const documentKey = `document:${documentId}` as const;
    const held = createLocalCopyWriter({
      key: { userId, documentKey, pageId },
      document: new Doc(),
      knownClientIds: new Set(),
      schemaVersion: getDocumentSchemaVersion(),
      onStateChange: (state) => {
        if (!isCancelled) {
          setHasCopy(state.hasCopy);
        }
      },
    });

    void settleWithin(
      readLocalCopies({ userId, documentKey }),
      LOCAL_COPIES_READ_TIMEOUT,
    ).then((copies) => {
      if (isCancelled || copies === null) {
        return;
      }

      writer.current = held;
      held.keep(copies);
    });

    return (): void => {
      isCancelled = true;
      writer.current = null;
    };
  }, [documentId, userId, pageId]);

  if (!hasCopy) {
    return null;
  }

  const canSave = copyStatus === "idle" || copyStatus === "error";
  const canDiscard =
    !isDiscarding &&
    (copyStatus === "idle" ||
      copyStatus === "error" ||
      copyStatus === "refused");

  return (
    <section
      aria-label="Unsaved changes"
      className="flex flex-col gap-3 rounded-lg border bg-muted px-4 py-3"
    >
      <p className="text-sm text-foreground-700">
        You have unsaved changes to this document in this browser. Save them as
        a new document, or discard them.{" "}
        <span role="alert">{COPY_MESSAGE[copyStatus]}</span>
      </p>
      <div className="flex gap-2">
        {canSave && (
          <Button type="button" variant="outline" onClick={saveAsCopy}>
            Save as a copy
          </Button>
        )}
        {canDiscard && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setIsDiscarding(true);
              void writer.current?.discard();
            }}
          >
            Discard changes
          </Button>
        )}
      </div>
    </section>
  );
};

export { AbandonedLocalCopy };
