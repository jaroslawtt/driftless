import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LOCAL_COPIES_READ_TIMEOUT } from "../constants/constants";
import { buildDocumentCopy } from "../helpers/build-document-copy.helper";
import { createDraftKey } from "../helpers/create-draft-key.helper";
import { settleWithin } from "../helpers/settle-within.helper";
import { type DocumentCopyStatus } from "../types/types";
import { getDocumentPath } from "~/libs/helpers/helpers";
import { type LocalCopyWriter } from "~/libs/packages/local-copies/local-copies";
import {
  type DocumentCreateActionResult,
  documentCreateAction,
} from "~/packages/documents/documents";

type Properties = {
  // The user the page was drawn for: the copy becomes their document, and
  // documentCreateAction refuses it when the session is someone else's.
  userId: string;
  // The writer whose records the copy is built from and deleted with;
  // null while the page has none.
  getWriter: () => LocalCopyWriter | null;
};

// "Save as a copy" (ADR-0014, decision 6): the page's local copy, which the
// server refused or the page cannot apply, becomes a new document of the
// user, "Copy of <title>", which then opens. The records are collected
// from the store (the page's own and those it read or holds), built into a
// document (buildDocumentCopy: a Y.Doc of their own, never the room's) and
// created with a draft id of the copy's own, kept for the page's life: a
// repeat after a lost answer gets the same document back, not a second one.
// Once created, the records it was built from go as Discard changes deletes
// them (each while it is as collected), and the page moves to the copy at
// once, without waiting for the deletion. A page left meanwhile only
// deletes: moving then would take the user away from wherever they went.
// What the store answers decides the rest: no record left (another tab took
// them over) — nothing to offer, the choice goes; no answer within
// LOCAL_COPIES_READ_TIMEOUT, or a failed read — "Couldn't save the copy",
// and the same button tries again; records that fail the checks — refused.
// One attempt at a time; after success the button stays inert until the
// page is left.
const useSaveAsCopy = ({
  userId,
  getWriter,
}: Properties): {
  copyStatus: DocumentCopyStatus;
  saveAsCopy: () => void;
} => {
  const router = useRouter();
  const [copyStatus, setCopyStatus] = useState<DocumentCopyStatus>("idle");
  const draftId = useRef<null | string>(null);
  const isBusy = useRef(false);
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;

    return (): void => {
      isMounted.current = false;
    };
  }, []);

  const save = useCallback(async (): Promise<void> => {
    const writer = getWriter();

    if (isBusy.current || writer === null) {
      return;
    }

    isBusy.current = true;
    setCopyStatus("saving");

    const collected = await settleWithin(
      writer.collect(),
      LOCAL_COPIES_READ_TIMEOUT,
    );

    if (collected === null || collected.status === "unavailable") {
      isBusy.current = false;
      setCopyStatus("error");

      return;
    }

    if (collected.status === "none") {
      isBusy.current = false;
      setCopyStatus("idle");

      return;
    }

    const { copies } = collected;
    const copy = buildDocumentCopy(copies);

    if (copy === null) {
      isBusy.current = false;
      setCopyStatus("refused");

      return;
    }

    draftId.current ??= createDraftKey();

    let result: DocumentCreateActionResult;

    try {
      result = await documentCreateAction(
        { state: copy.state, draftId: draftId.current },
        userId,
      );
    } catch {
      // The action could not be reached, or its answer was lost.
      result = { status: "error", message: "" };
    }

    switch (result.status) {
      case "success": {
        void writer.discard(copies);

        if (isMounted.current) {
          router.push(getDocumentPath(result.data.id));
        }

        return;
      }

      case "invalid":
      case "too-large": {
        setCopyStatus("refused");
        break;
      }

      case "session-changed": {
        setCopyStatus("session-changed");
        break;
      }

      case "error":
      case "not-sent": {
        setCopyStatus("error");
        break;
      }

      default: {
        const exhaustive: never = result;

        return exhaustive;
      }
    }

    isBusy.current = false;
  }, [getWriter, router, userId]);

  const saveAsCopy = useCallback((): void => {
    void save();
  }, [save]);

  return { copyStatus, saveAsCopy };
};

export { useSaveAsCopy };
