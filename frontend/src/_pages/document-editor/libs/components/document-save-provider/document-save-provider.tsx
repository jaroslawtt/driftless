"use client";
import { DocumentAccess, type DocumentAccessValue } from "@shared/index";
import { type Editor } from "@tiptap/react";
import {
  createContext,
  type FC,
  type PropsWithChildren,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createDocumentSaver,
  reloadPage,
  savedVersions,
} from "../../helpers/helpers";
import { type AutosaveStatus, type StoredDocument } from "../../types/types";
import { AppRoute } from "~/libs/enums/enums";

type DocumentSave = {
  status: AutosaveStatus;
  // null while the new document has not been created yet.
  document: null | StoredDocument;
  // What the signed-in user may do with the document (ADR-0008): a viewer
  // reads, an editor saves, the owner also shares.
  access: DocumentAccessValue;
  // Told about every edit, with the editor to read the document from.
  onEdit: (editor: Editor) => void;
  // Sends the failed save again ("Couldn't save" → Retry) and puts focus
  // back in the text: the Retry button goes away as the save starts.
  retry: () => void;
  // Loads the page again without the browser's "Leave site?" (the status's
  // Reload after a conflict or a lost right to edit): pressing it is the
  // user's choice to drop the edits that cannot be saved.
  reloadWithoutPrompt: () => void;
};

type Properties = PropsWithChildren<{
  // null on /documents/new: the first edit creates the document.
  document: null | StoredDocument;
  // The caller's access from GET /documents/:id; the owner's on a draft,
  // which only its author can open.
  access: DocumentAccessValue;
}>;

const DocumentSaveContext = createContext<DocumentSave | null>(null);

const ignoreEdit = (): void => undefined;

// Whether closing or reloading the tab should ask first (beforeunload): an
// edit is not saved yet — it waits for the pause, is being sent, failed, or
// can no longer be saved from this page (conflict, forbidden), where the
// text in the editor is the only copy left and the user may want to copy it
// out before leaving.
const isLeaveGuarded = (status: AutosaveStatus): boolean => {
  switch (status) {
    case "pending":
    case "saving":
    case "error":
    case "invalid":
    case "too-large":
    case "conflict":
    case "forbidden": {
      return true;
    }
    case "idle":
    case "saved": {
      return false;
    }
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
};

// The page's autosave (ADR-0007; how and when it saves: createDocumentSaver
// and createAutosave), in a context around the whole editor page: the
// workspace reports edits, the top bar shows where saving stands and the
// status bar the version, and they sit in different server-rendered parts
// of the page.
//
// Leaving the page — closing the tab, switching away from it, or moving to
// another page of the app — sends whatever is not saved yet, without
// waiting for the pause. A closing tab may not let the request finish:
// that attempt is best effort. While something is not saved yet — an edit
// waits for the pause, a save is in flight, the last one failed, or it hit
// a change saved elsewhere or a lost right to edit — closing or reloading
// the tab asks first (beforeunload). The status's own Reload button, the
// way out of a conflict, does not: the user chose to drop those edits
// (reloadWithoutPrompt).
//
// A viewer's page saves nothing (ADR-0008): no saver is created, edits are
// ignored, and leaving the page sends nothing. The editor is read-only for
// a viewer anyway; this keeps a stray transaction from becoming a request
// the backend would refuse with a 403.
const DocumentSaveProvider: FC<Properties> = ({
  document: initialDocument,
  access,
  children,
}) => {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [document, setDocument] = useState(initialDocument);
  const [saver] = useState(() => {
    return access === DocumentAccess.VIEWER
      ? null
      : createDocumentSaver({
          document: initialDocument,
          onStatusChange: setStatus,
          onSaved: setDocument,
        });
  });
  // Set right before reloadWithoutPrompt reloads: the beforeunload that
  // reload fires lets the page go.
  const isReloadRequested = useRef(false);
  const isDraft = initialDocument === null;
  // Back and Forward bring the page back from the router's in-memory cache
  // as it was first rendered: this tab has saved the document since, so
  // its content and version are old, and the next save would be refused as
  // a change saved elsewhere. Such a page does not save; loading it again gets
  // the document as it is now. A reload, not router.refresh(): the refresh
  // would bring new props, but the editor takes its content only when it is
  // created and the saver its version, so both would stay old.
  const [isStale] = useState(() => {
    return (
      initialDocument !== null &&
      (savedVersions.get(initialDocument.id) ?? 0) > initialDocument.version
    );
  });

  useEffect(() => {
    // A draft page shown at a document's address: the browser went back to
    // an entry whose URL this page itself replaced after creating the
    // document, and the router brought back the draft it remembered. That
    // blank draft is not the document; loading the address shows it.
    const isDraftAtDocumentAddress =
      isDraft &&
      window.location.pathname.startsWith(
        AppRoute.DOCUMENT.replace(":id", ""),
      ) &&
      window.location.pathname !== AppRoute.NEW_DOCUMENT;

    if (isStale || isDraftAtDocumentAddress) {
      reloadPage();
    }
  }, [isDraft, isStale]);

  useEffect(() => {
    if (!isLeaveGuarded(status)) {
      return;
    }

    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      // The Reload button lets one unload through. If that reload is
      // stopped, the page stays and the next close asks again.
      if (isReloadRequested.current) {
        isReloadRequested.current = false;

        return;
      }

      event.preventDefault();
    };

    window.addEventListener("beforeunload", onBeforeUnload);

    return (): void => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [status]);

  useEffect(() => {
    if (saver === null) {
      return;
    }

    const onVisibilityChange = (): void => {
      if (window.document.visibilityState === "hidden") {
        saver.flush();
      }
    };

    saver.setMounted(true);
    window.addEventListener("pagehide", saver.flush);
    window.document.addEventListener("visibilitychange", onVisibilityChange);

    return (): void => {
      window.removeEventListener("pagehide", saver.flush);
      window.document.removeEventListener(
        "visibilitychange",
        onVisibilityChange,
      );
      // Moving to another page of the app unmounts this one.
      saver.setMounted(false);
      saver.flush();
    };
  }, [saver]);

  const value = useMemo(
    (): DocumentSave => ({
      status,
      document,
      access,
      onEdit: saver === null || isStale ? ignoreEdit : saver.onEdit,
      retry: (): void => {
        saver?.flush();
        saver?.focusEditor();
      },
      reloadWithoutPrompt: (): void => {
        isReloadRequested.current = true;
        reloadPage();
      },
    }),
    [status, document, access, saver, isStale],
  );

  return <DocumentSaveContext value={value}>{children}</DocumentSaveContext>;
};

const useDocumentSave = (): DocumentSave => {
  const save = use(DocumentSaveContext);

  if (save === null) {
    throw new Error("useDocumentSave is used outside DocumentSaveProvider");
  }

  return save;
};

export { DocumentSaveProvider, useDocumentSave };
