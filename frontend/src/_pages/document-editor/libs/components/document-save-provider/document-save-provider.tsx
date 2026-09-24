"use client";
import { type Editor } from "@tiptap/react";
import {
  createContext,
  type FC,
  type PropsWithChildren,
  use,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createDocumentSaver } from "../../helpers/helpers";
import { type AutosaveStatus, type StoredDocument } from "../../types/types";
import { AppRoute } from "~/libs/enums/enums";

type DocumentSave = {
  status: AutosaveStatus;
  // null while the new document has not been created yet.
  document: null | StoredDocument;
  // Told about every edit, with the editor to read the document from.
  onEdit: (editor: Editor) => void;
  // Sends the failed save again ("Couldn't save" → Retry).
  retry: () => void;
};

type Properties = PropsWithChildren<{
  // null on /documents/new: the first edit creates the document.
  document: null | StoredDocument;
}>;

const DocumentSaveContext = createContext<DocumentSave | null>(null);

// The page's autosave (ADR-0007; how and when it saves: createDocumentSaver
// and createAutosave), in a context around the whole editor page: the
// workspace reports edits, the top bar shows where saving stands and the
// status bar the version, and they sit in different server-rendered parts
// of the page.
//
// Leaving the page — closing the tab, switching away from it, or moving to
// another page of the app — sends whatever is not saved yet, without
// waiting for the pause. A closing tab may not let the request finish:
// that attempt is best effort.
const DocumentSaveProvider: FC<Properties> = ({
  document: initialDocument,
  children,
}) => {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [document, setDocument] = useState(initialDocument);
  const [saver] = useState(() => {
    return createDocumentSaver({
      document: initialDocument,
      onStatusChange: setStatus,
      onSaved: setDocument,
    });
  });
  const isDraft = initialDocument === null;

  useEffect(() => {
    // A draft page shown at a document's address: the browser went back to
    // an entry whose URL this page itself replaced after creating the
    // document, and the router brought back the draft it remembered. That
    // blank draft is not the document; loading the address shows it.
    if (
      isDraft &&
      window.location.pathname.startsWith(
        AppRoute.DOCUMENT.replace(":id", ""),
      ) &&
      window.location.pathname !== AppRoute.NEW_DOCUMENT
    ) {
      window.location.reload();
    }
  }, [isDraft]);

  useEffect(() => {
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
      onEdit: saver.onEdit,
      retry: saver.flush,
    }),
    [status, document, saver],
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
