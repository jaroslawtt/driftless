"use client";
import { type FC } from "react";
import { NEW_DOCUMENT } from "../../constants/constants";
import { DocumentWorkspace } from "../document-workspace/document-workspace";
import { useDraftDocument } from "../draft-document-provider/draft-document-provider";
import { EmptyDocumentState } from "../empty-document-state/empty-document-state";

// The document editor on a new, blank document: the caret starts in the
// title, templates show until the first edit, and the title's text is passed
// up to DraftDocumentProvider for the breadcrumb and the sidebar.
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
    />
  );
};

export { NewDocumentWorkspace };
