"use client";
import { type FC } from "react";
import { NEW_DOCUMENT } from "../../constants/constants";
import { isCollaborationFinal } from "../../helpers/helpers";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { DocumentWorkspace } from "../document-workspace/document-workspace";
import { useDraftDocument } from "../draft-document-provider/draft-document-provider";
import { EmptyDocumentState } from "../empty-document-state/empty-document-state";

// The new document's design sets the text 56px under the toolbar (44px on an
// existing document) and its title 10px over the first line (8px there).
const NEW_DOCUMENT_COLUMN_CLASS = "pt-14 [&_.document-content>h1]:mb-2.5";

// The document editor on a new, blank document: the caret starts in the
// title, the templates show whenever the text is blank (hidden by the first
// character or a template, back if everything is deleted again), and the
// title's text is passed up to DraftDocumentProvider for the breadcrumb and
// the sidebar. The editor works on the page's local Y.Doc from the start
// (ADR-0010, decision 6): every change, a template included, goes into it,
// the first one creates the document and later ones reach the room once
// the page connects (DocumentSaveProvider). The status bar says "Not saved
// yet" until then. Once the connection is refused for good the editor is
// read-only, as on a stored document.
const NewDocumentWorkspace: FC = () => {
  const { setHeading } = useDraftDocument();
  const {
    document,
    yDocument,
    presence,
    collaboration,
    reportContentError,
    onEdit,
  } = useDocumentSave();
  const isEditable =
    collaboration === null || !isCollaborationFinal(collaboration.status);

  return (
    <DocumentWorkspace
      title={NEW_DOCUMENT.title}
      editedLabel=""
      createdLabel={
        document === null
          ? NEW_DOCUMENT.unsavedLabel
          : NEW_DOCUMENT.createdLabel
      }
      content={NEW_DOCUMENT.content}
      isEditable={isEditable}
      autofocus
      onHeadingChange={setHeading}
      onEdit={onEdit}
      collaboration={{
        document: yDocument,
        presence,
        onContentError: reportContentError,
      }}
      renderEmptyState={(editor) => <EmptyDocumentState editor={editor} />}
      className={NEW_DOCUMENT_COLUMN_CLASS}
    />
  );
};

export { NewDocumentWorkspace };
