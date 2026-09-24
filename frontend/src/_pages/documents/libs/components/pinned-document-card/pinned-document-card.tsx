import Link from "next/link";
import { type FC } from "react";
import { type PinnedDocument } from "../../types/types";
import { DocumentStatusLabel } from "../document-status-label/document-status-label";
import { CollaboratorAvatars } from "~/libs/components/components";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  document: PinnedDocument;
};

// A card whose document has a page opens it: the title is the link, and its
// ::after stretches over the whole card, so the card is one click target
// while the article keeps its heading and a screen reader hears one link.
// The card shows the link's keyboard focus as its own ring.
const PinnedDocumentCard: FC<Properties> = ({ document }) => {
  const headingId = `pinned-${document.id}`;

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        "relative flex h-[176px] flex-col rounded-lg border bg-card p-4 text-card-foreground",
        document.href !== null &&
          "transition-colors hover:border-foreground-300 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50",
      )}
    >
      <div className="flex items-center justify-between gap-2 pb-[9px]">
        <h3 id={headingId} className="truncate text-[14.5px] font-medium">
          {document.href === null ? (
            document.title
          ) : (
            <Link
              href={document.href}
              className="outline-none after:absolute after:inset-0 after:rounded-lg"
            >
              {document.title}
            </Link>
          )}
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
