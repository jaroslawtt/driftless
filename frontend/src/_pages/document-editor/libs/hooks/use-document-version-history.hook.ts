import {
  type DocumentVersionDetailResponseDto,
  type DocumentVersionMetadataDto,
} from "@shared/index";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  documentVersionCreateAction,
  documentVersionDeleteAction,
  documentVersionGetAction,
  documentVersionsListAction,
  type DocumentVersionsFailure,
} from "~/packages/document-versions/document-versions";
import { documentSharingGetAction } from "~/packages/documents/documents";

type Timeline =
  | { status: "error"; message: string }
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ready";
      items: DocumentVersionMetadataDto[];
      nextCursor: null | string;
      more:
        | { status: "error"; message: string }
        | { status: "idle" | "loading" };
    };

type VersionView =
  | { status: "error"; versionId: string; message: string }
  | { status: "loading"; versionId: string }
  | {
      status: "ready";
      versionId: string;
      detail: DocumentVersionDetailResponseDto;
    };

type MutationResult =
  | { status: "error"; reason: DocumentVersionsFailure; message: string }
  | { status: "success"; freedBytes: number };

type Properties = {
  documentId: string;
  // The owner reads the members' emails to name who made a checkpoint.
  isOwner: boolean;
};

const isAccessLost = (reason: DocumentVersionsFailure): boolean => {
  return reason === "not-found" || reason === "forbidden";
};

const sortNewestFirst = (
  items: DocumentVersionMetadataDto[],
): DocumentVersionMetadataDto[] => {
  return items.toSorted((a, b) => b.historySequence - a.historySequence);
};

const mergeItems = (
  current: DocumentVersionMetadataDto[],
  added: DocumentVersionMetadataDto[],
): DocumentVersionMetadataDto[] => {
  const known = new Set(current.map((item) => item.id));

  return sortNewestFirst([
    ...current,
    ...added.filter((item) => !known.has(item.id)),
  ]);
};

// The state of one document's history panel (ADR-0017; ticket
// version-history/05): the timeline pages, the version being previewed and
// the one it is compared with, the checkpoint and delete calls. Nothing
// here reaches the live editor, its Y.Doc or its UndoManager: a version's
// content stays in this state and is drawn by a static render.
//
// Every answer is checked against `epoch` (bumped on reset and unmount) and
// the preview's own token, so a response that comes back after the document,
// the session or the selection changed is dropped. A 404 or 403 from any
// call means the caller's access is gone or lower: everything loaded is
// dropped and `isGone` stays until the panel is rebuilt.
const useDocumentVersionHistory = ({ documentId, isOwner }: Properties) => {
  const epoch = useRef(0);
  const previewToken = useRef(0);
  const compareToken = useRef(0);
  const [timeline, setTimeline] = useState<Timeline>({ status: "idle" });
  const [preview, setPreview] = useState<null | VersionView>(null);
  const [compare, setCompare] = useState<null | VersionView>(null);
  const [isGone, setIsGone] = useState(false);
  const [memberEmails, setMemberEmails] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const itemsRef = useRef<DocumentVersionMetadataDto[]>([]);

  useEffect(() => {
    itemsRef.current = timeline.status === "ready" ? timeline.items : [];
  }, [timeline]);

  useEffect(() => {
    return (): void => {
      epoch.current += 1;
    };
  }, []);

  // Forgets everything loaded and ignores every call still out.
  const clear = useCallback((): void => {
    epoch.current += 1;
    previewToken.current += 1;
    compareToken.current += 1;
    setTimeline({ status: "idle" });
    setPreview(null);
    setCompare(null);
    setMemberEmails(new Map());
  }, []);

  const drop = useCallback((): void => {
    clear();
    setIsGone(true);
  }, [clear]);

  const load = useCallback(async (): Promise<void> => {
    const current = epoch.current;

    setTimeline({ status: "loading" });

    const result = await documentVersionsListAction(documentId);

    if (current !== epoch.current) {
      return;
    }

    if (result.status === "error") {
      if (isAccessLost(result.reason)) {
        drop();

        return;
      }

      setTimeline({ status: "error", message: result.message });

      return;
    }

    setTimeline({
      status: "ready",
      items: sortNewestFirst(result.data.items),
      nextCursor: result.data.nextCursor,
      more: { status: "idle" },
    });
  }, [documentId, drop]);

  const open = useCallback((): void => {
    if (isGone) {
      return;
    }

    void load();

    if (isOwner) {
      const current = epoch.current;

      void documentSharingGetAction(documentId).then((result) => {
        if (current !== epoch.current || result.status !== "success") {
          return;
        }

        setMemberEmails(
          new Map(
            result.data.members.map((member) => [member.userId, member.email]),
          ),
        );
      });
    }
  }, [documentId, isGone, isOwner, load]);

  const loadMore = useCallback(async (): Promise<void> => {
    if (
      timeline.status !== "ready" ||
      timeline.nextCursor === null ||
      timeline.more.status === "loading"
    ) {
      return;
    }

    const current = epoch.current;
    const { nextCursor } = timeline;

    setTimeline({ ...timeline, more: { status: "loading" } });

    const result = await documentVersionsListAction(documentId, nextCursor);

    if (current !== epoch.current) {
      return;
    }

    if (result.status === "error") {
      if (isAccessLost(result.reason)) {
        drop();

        return;
      }

      setTimeline((latest) => {
        return latest.status === "ready"
          ? {
              ...latest,
              more: { status: "error", message: result.message },
            }
          : latest;
      });

      return;
    }

    const { data } = result;

    setTimeline((latest) => {
      return latest.status === "ready"
        ? {
            status: "ready",
            items: mergeItems(latest.items, data.items),
            nextCursor: data.nextCursor,
            more: { status: "idle" },
          }
        : latest;
    });
  }, [documentId, drop, timeline]);

  const readVersion = useCallback(
    async (
      versionId: string,
      token: { current: number },
      set: (view: null | VersionView) => void,
    ): Promise<void> => {
      const current = epoch.current;

      token.current += 1;

      const mine = token.current;

      set({ status: "loading", versionId });

      const result = await documentVersionGetAction(documentId, versionId);

      if (current !== epoch.current || mine !== token.current) {
        return;
      }

      if (result.status === "error") {
        if (isAccessLost(result.reason)) {
          drop();

          return;
        }

        set({ status: "error", versionId, message: result.message });

        return;
      }

      set({ status: "ready", versionId, detail: result.data });
    },
    [documentId, drop],
  );

  const showVersion = useCallback(
    (versionId: string): void => {
      compareToken.current += 1;
      setCompare(null);
      void readVersion(versionId, previewToken, setPreview);
    },
    [readVersion],
  );

  const closeVersion = useCallback((): void => {
    previewToken.current += 1;
    compareToken.current += 1;
    setPreview(null);
    setCompare(null);
  }, []);

  const compareWith = useCallback(
    (versionId: null | string): void => {
      if (versionId === null) {
        compareToken.current += 1;
        setCompare(null);

        return;
      }

      void readVersion(versionId, compareToken, setCompare);
    },
    [readVersion],
  );

  const createCheckpoint = useCallback(
    async (name: string): Promise<MutationResult> => {
      const current = epoch.current;
      const result = await documentVersionCreateAction(documentId, { name });

      if (current !== epoch.current) {
        return { status: "error", reason: "error", message: "" };
      }

      if (result.status === "error") {
        if (isAccessLost(result.reason)) {
          drop();
        }

        return result;
      }

      const created = result.data.version;

      // Only what the backend answered goes into the list.
      setTimeline((latest) => {
        return latest.status === "ready"
          ? { ...latest, items: mergeItems(latest.items, [created]) }
          : latest;
      });

      return { status: "success", freedBytes: 0 };
    },
    [documentId, drop],
  );

  const deleteVersion = useCallback(
    async (versionId: string): Promise<MutationResult> => {
      const current = epoch.current;
      const bytes =
        itemsRef.current.find((item) => item.id === versionId)?.contentBytes ??
        0;
      const result = await documentVersionDeleteAction(documentId, versionId);

      if (current !== epoch.current) {
        return { status: "error", reason: "error", message: "" };
      }

      if (result.status === "error") {
        if (isAccessLost(result.reason)) {
          drop();
        }

        return result;
      }

      setTimeline((latest) => {
        return latest.status === "ready"
          ? {
              ...latest,
              items: latest.items.filter((item) => item.id !== versionId),
            }
          : latest;
      });
      setPreview((view) => (view?.versionId === versionId ? null : view));
      setCompare((view) => (view?.versionId === versionId ? null : view));

      return { status: "success", freedBytes: bytes };
    },
    [documentId, drop],
  );

  return {
    timeline,
    preview,
    compare,
    isGone,
    memberEmails,
    open,
    retry: load,
    close: clear,
    loadMore,
    showVersion,
    closeVersion,
    compareWith,
    createCheckpoint,
    deleteVersion,
  };
};

export {
  type MutationResult,
  type Timeline,
  useDocumentVersionHistory,
  type VersionView,
};
