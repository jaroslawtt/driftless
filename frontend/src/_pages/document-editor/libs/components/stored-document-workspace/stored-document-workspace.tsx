"use client";
import { DocumentAccess } from "@shared/index";
import { type JSONContent } from "@tiptap/react";
import { type FC, useState } from "react";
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
// Once a save from this tab went through, the document was edited just now,
// whatever the page said when it was drawn. A viewer reads the document
// without a toolbar and cannot change it (ADR-0008); the page's autosave
// ignores a viewer's edits anyway.
const StoredDocumentWorkspace: FC<Properties> = ({
  title,
  editedLabel,
  createdLabel,
  content,
}) => {
  const { document, access, onEdit } = useDocumentSave();
  const [initialVersion] = useState(document?.version);
  const hasSaved = document !== null && document.version !== initialVersion;

  return (
    <DocumentWorkspace
      title={title}
      editedLabel={hasSaved ? "Edited just now" : editedLabel}
      createdLabel={
        document === null
          ? createdLabel
          : `${createdLabel} · version ${document.version}`
      }
      content={content}
      isEditable={access !== DocumentAccess.VIEWER}
      onEdit={onEdit}
    />
  );
};

export { StoredDocumentWorkspace };
