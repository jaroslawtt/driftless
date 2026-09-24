"use client";
import { type FC } from "react";
import { NEW_DOCUMENT } from "../../constants/constants";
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
// the sidebar.
const NewDocumentWorkspace: FC = () => {
  const { setHeading } = useDraftDocument();

  return (
    <DocumentWorkspace
      title={NEW_DOCUMENT.title}
      editedLabel=""
      createdLabel={NEW_DOCUMENT.createdLabel}
      content={NEW_DOCUMENT.content}
      autofocus
      onHeadingChange={setHeading}
      renderEmptyState={(editor) => <EmptyDocumentState editor={editor} />}
      className={NEW_DOCUMENT_COLUMN_CLASS}
    />
  );
};

export { NewDocumentWorkspace };
