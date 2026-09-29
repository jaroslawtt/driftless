import { DEFAULT_DOCUMENT_TITLE } from "@shared/index";
import { type Editor } from "@tiptap/react";
import {
  type AutosaveOutcome,
  type AutosaveStatus,
  type StoredDocument,
} from "../types/types";
import { createAutosave } from "./create-autosave.helper";
import { toPlainDocumentContent } from "./to-plain-document-content.helper";
import { getDocumentPath } from "~/libs/helpers/helpers";
import {
  documentCreateAction,
  documentUpdateAction,
} from "~/packages/documents/documents";

// The pause after the last edit before the document is saved.
const AUTOSAVE_DELAY = 1000;

// The version each document's last save in this tab left, by id. It outlives
// the page: Back and Forward bring a page back from the router's in-memory
// cache with the content and version it was first rendered with, and a save
// from there would send an old version and be refused as a change saved
// elsewhere (409). DocumentSaveProvider compares it with the version it was
// given.
// A full load starts it empty, and the page it loads is fresh.
const savedVersions = new Map<string, number>();

type Options = {
  // null on /documents/new: the first save creates the document.
  document: null | StoredDocument;
  onStatusChange: (status: AutosaveStatus) => void;
  // The document as the last save left it: its id and new version.
  onSaved: (document: StoredDocument) => void;
};

type DocumentSaver = {
  // An edit happened in this editor.
  onEdit: (editor: Editor) => void;
  // Save now whatever is not saved yet.
  flush: () => void;
  // Puts focus back in the editor the last edit came from.
  focusEditor: () => void;
  // Whether the page is still open: a save that comes back after the page
  // was left must not move the address of the page the user went to.
  setMounted: (isMounted: boolean) => void;
};

// What one editor page saves, and how (ADR-0007). Each save sends the whole
// document as the editor has it at that moment, through the server actions,
// so the session token stays on the Next server. The new document's first
// save creates it (POST) and moves the address to /documents/<id> with
// history.replaceState: Next's App Router picks up the new URL without a
// navigation, so the page — editor, text, caret, undo history — stays
// mounted, where router.replace would render the [id] page in its place and
// start the editor over. Every later save is a PATCH with the version the
// last answer gave. createAutosave decides when to save.
const createDocumentSaver = ({
  document,
  onStatusChange,
  onSaved,
}: Options): DocumentSaver => {
  let editor: Editor | null = null;
  let current = document;
  let isMounted = false;

  const save = async (): Promise<AutosaveOutcome> => {
    if (editor === null) {
      return "saved";
    }

    // The backend names the document after its first heading; this is only
    // the fallback when there is none. The content goes as plain data: the
    // editor's JSON carries objects without a prototype, which a server
    // action cannot take (toPlainDocumentContent).
    const payload = {
      title: DEFAULT_DOCUMENT_TITLE,
      content: toPlainDocumentContent(editor.getJSON()),
    };
    const sent = current;
    const result =
      sent === null
        ? await documentCreateAction(payload)
        : await documentUpdateAction(sent.id, {
            ...payload,
            version: sent.version,
          });

    if (result.status !== "success") {
      return result.status;
    }

    current = { id: result.data.id, version: result.data.version };
    savedVersions.set(current.id, current.version);
    onSaved(current);

    if (sent === null && isMounted) {
      window.history.replaceState(null, "", getDocumentPath(current.id));
    }

    return "saved";
  };

  const autosave = createAutosave({
    delay: AUTOSAVE_DELAY,
    save,
    onStatusChange,
  });

  return {
    onEdit: (next) => {
      editor = next;
      autosave.schedule();
    },
    flush: autosave.flush,
    focusEditor: (): void => {
      editor?.commands.focus();
    },
    setMounted: (next) => {
      isMounted = next;
    },
  };
};

export { createDocumentSaver, savedVersions };
