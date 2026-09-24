import { type FC } from "react";
import { PinnedStatus } from "../../enums/enums";
import {
  type PinnedDocument,
  type PinnedDocumentStatus,
} from "../../types/types";
import { CollaboratorAvatars } from "../collaborator-avatars/collaborator-avatars";
import { Badge } from "~/libs/components/ui/ui";

type Properties = {
  document: PinnedDocument;
};

const StatusLabel: FC<{ status: PinnedDocumentStatus }> = ({ status }) => {
  switch (status.kind) {
    case PinnedStatus.EDITING: {
      return (
        <span className="inline-flex shrink-0 items-center gap-[5px] text-[11.5px] text-soft-foreground">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-primary"
          />
          {status.label}
        </span>
      );
    }

    case PinnedStatus.SHARED: {
      return (
        <Badge
          variant="outline"
          className="h-5 rounded-md px-[7px] text-[11px] font-normal text-medium-foreground"
        >
          {status.label}
        </Badge>
      );
    }

    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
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
        {document.status && <StatusLabel status={document.status} />}
      </div>
      <p className="flex-1 overflow-hidden font-serif text-[13.5px] leading-[1.55] text-muted-foreground">
        {document.excerpt}
      </p>
      <div className="flex items-center justify-between border-t border-muted pt-3">
        <CollaboratorAvatars collaborators={document.collaborators} />
        <span className="text-[11.5px] text-subtle-foreground">
          {document.editedLabel}
        </span>
      </div>
    </article>
  );
};

export { PinnedDocumentCard };
