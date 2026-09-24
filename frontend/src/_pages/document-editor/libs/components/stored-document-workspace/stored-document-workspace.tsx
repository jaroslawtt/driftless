"use client";
import { type JSONContent } from "@tiptap/react";
import { type FC } from "react";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { DocumentWorkspace } from "../document-workspace/document-workspace";

type Properties = {
  title: string;
  editedLabel: string;
  createdLabel: string;
  content: JSONContent;
};

// The document editor on a document the backend has: every edit goes to the
// page's autosave, and the status bar shows the version the last save left.
const StoredDocumentWorkspace: FC<Properties> = ({
  title,
  editedLabel,
  createdLabel,
  content,
}) => {
  const { document, onEdit } = useDocumentSave();

  return (
    <DocumentWorkspace
      title={title}
      editedLabel={editedLabel}
      createdLabel={
        document === null
          ? createdLabel
          : `${createdLabel} · version ${document.version}`
      }
      content={content}
      onEdit={onEdit}
    />
  );
};

export { StoredDocumentWorkspace };
