"use client";
import { DocumentAccess } from "@shared/index";
import { type JSONContent } from "@tiptap/react";
import { type FC, useCallback, useRef } from "react";
import { AttachmentMessage } from "../../helpers/get-attachment-message.helper";
import { isCollaborationFinal } from "../../helpers/helpers";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import {
  DocumentWorkspace,
  PendingDocumentWorkspace,
} from "../document-workspace/document-workspace";

type Properties = {
  title: string;
  editedLabel: string;
  createdLabel: string;
  // The document as GET /documents/:id read it: the static HTML until the
  // first sync.
  content: JSONContent;
  // The stored document's id: images and files are served under it.
  documentId: string;
};

// The document editor on a document the backend has, edited live in its
// room (ADR-0010). Until the first sync the page shows the static HTML
// (PendingDocumentWorkspace); then the editor mounts on the synced Y.Doc,
// which from then on carries every change, this tab's and everyone else's.
// Once the document changed it was edited just now, whatever the page said
// when it was drawn. The status bar shows no version: it counts the room's
// writes, not anyone's saves.
//
// After Restore of a document in Trash (requestTextFocus) the editor takes
// the focus as it mounts: the banner's button that held it is gone.
//
// A viewer reads the document live, read-only (ADR-0008); so does everyone
// once the connection was refused for good (the top bar says why).
const CollaborativeDocumentWorkspace: FC<Properties> = ({
  title,
  editedLabel,
  createdLabel,
  content,
  documentId,
}) => {
  const {
    access,
    collaboration,
    yDocument,
    presence,
    reportContentError,
    isTextFocusRequested,
  } = useDocumentSave();
  const isEditable =
    access !== DocumentAccess.VIEWER &&
    (collaboration === null || !isCollaborationFinal(collaboration.status));
  const scrollOffsetReference = useRef(0);
  const preserveScrollPosition = useCallback(
    (element: HTMLDivElement | null) => {
      if (element === null) {
        return;
      }

      element.scrollTop = scrollOffsetReference.current;

      // Sync replaces the pending workspace, including its scroll element.
      // Capture the latest position at detach, so scrolling while the room
      // connects is preserved. The page's document key resets this reference
      // on navigation; an intentional editor autofocus can still scroll later.
      return () => {
        scrollOffsetReference.current = element.scrollTop;
      };
    },
    [],
  );

  if (collaboration === null || !collaboration.isSynced) {
    return (
      <PendingDocumentWorkspace
        title={title}
        editedLabel={editedLabel}
        createdLabel={createdLabel}
        content={content}
        documentId={documentId}
        isEditable={isEditable}
        scrollAreaRef={preserveScrollPosition}
      />
    );
  }

  return (
    <DocumentWorkspace
      title={title}
      editedLabel={collaboration.hasChanged ? "Edited just now" : editedLabel}
      createdLabel={createdLabel}
      content={content}
      documentId={documentId}
      isEditable={isEditable}
      attachmentsBlockedReason={
        collaboration.status === "offline" ? AttachmentMessage.OFFLINE : null
      }
      canDeleteAttachments={access === DocumentAccess.OWNER}
      autofocus={isTextFocusRequested}
      scrollAreaRef={preserveScrollPosition}
      collaboration={{
        document: yDocument,
        presence,
        onContentError: reportContentError,
      }}
    />
  );
};

export { CollaborativeDocumentWorkspace };
