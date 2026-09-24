import { type FC } from "react";
import { type PinnedDocument } from "../../types/types";
import { CollaboratorAvatars } from "../collaborator-avatars/collaborator-avatars";
import { DocumentStatusLabel } from "../document-status-label/document-status-label";

type Properties = {
  document: PinnedDocument;
};

const PinnedDocumentCard: FC<Properties> = ({ document }) => {
  const headingId = `pinned-${document.id}`;

  return (
    <article
      aria-labelledby={headingId}
      className="flex h-[176px] flex-col rounded-lg border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-center justify-between gap-2 pb-[9px]">
        <h3 id={headingId} className="truncate text-[14.5px] font-medium">
          {document.title}
        </h3>
        {document.status && <DocumentStatusLabel status={document.status} />}
      </div>
      <p className="flex-1 overflow-hidden font-serif text-[13.5px] leading-[1.55] text-muted-foreground">
        {document.excerpt}
      </p>
      <div className="flex items-center justify-between border-t border-muted pt-3">
        <CollaboratorAvatars collaborators={document.collaborators} />
        <span className="text-[11.5px] text-muted-foreground">
          {document.editedLabel}
        </span>
      </div>
    </article>
  );
};

export { PinnedDocumentCard };
