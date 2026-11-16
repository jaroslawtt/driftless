import { type Editor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createAttachmentUploader } from "../helpers/create-attachment-uploader.helper";
import { setAttachmentDocumentId } from "../helpers/set-attachment-document-id.helper";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext } from "~/libs/helpers/get-path-with-next.helper";
import {
  attachmentCopyAction,
  uploadAttachment,
} from "~/packages/attachments/attachments";

type Properties = {
  editor: Editor | null;
  // The stored document; null on a draft nothing has created yet.
  documentId: null | string;
  // Why a file cannot be sent now (offline), null when it can.
  blockedReason: null | string;
};

type AttachmentUpload = {
  // Read by the polite status region.
  status: string;
  // The last refusal, for the alert region; `key` makes a repeated text read
  // out again.
  alert: { key: number; text: string } | null;
  announce: (text: string) => void;
  showAlert: (text: string) => void;
  clearAlert: () => void;
};

const goToSessionExpired = (): void => {
  const { pathname, search } = window.location;

  window.location.assign(
    getPathWithNext(AppRoute.SESSION_EXPIRED, `${pathname}${search}`),
  );
};

// Wires the page's uploader (createAttachmentUploader) to its editor and
// hands back what the status regions show (ADR-0022, decision 9). The
// document and the reason are read when a file arrives, so a page that goes
// offline or whose draft gets created needs no new uploader.
const useAttachmentUpload = ({
  editor,
  documentId,
  blockedReason,
}: Properties): AttachmentUpload => {
  const [status, setStatus] = useState("");
  const [alert, setAlert] = useState<AttachmentUpload["alert"]>(null);
  const counter = useRef(0);
  const context = useRef({ documentId, blockedReason });
  const announce = useCallback((text: string): void => {
    setStatus(text);
  }, []);
  const showAlert = useCallback((text: string): void => {
    counter.current += 1;
    setAlert({ key: counter.current, text });
  }, []);
  const clearAlert = useCallback((): void => {
    setAlert(null);
  }, []);

  useEffect(() => {
    context.current = { documentId, blockedReason };
  }, [documentId, blockedReason]);

  useEffect(() => {
    if (editor !== null) {
      setAttachmentDocumentId(editor, documentId);
    }
  }, [editor, documentId]);

  useEffect(() => {
    if (editor === null) {
      return;
    }

    const uploader = createAttachmentUploader({
      editor,
      getContext: () => context.current,
      announce,
      alert: showAlert,
      onUnauthorized: goToSessionExpired,
      upload: uploadAttachment,
      copy: attachmentCopyAction,
    });

    return uploader.destroy;
  }, [editor, announce, showAlert]);

  return {
    status,
    alert,
    announce,
    showAlert,
    clearAlert,
  };
};

export { type AttachmentUpload, useAttachmentUpload };
