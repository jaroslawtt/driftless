import { type FC } from "react";
import { SharedBadge } from "~/_pages/documents/libs/components/shared-badge/shared-badge";
import { SharedByLabel } from "~/_pages/documents/libs/components/shared-by-label/shared-by-label";
import { UnsentChangesBadge } from "~/_pages/documents/libs/components/unsent-changes-badge/unsent-changes-badge";
import { type DocumentListItem } from "~/_pages/documents/libs/types/types";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { type Collaborator } from "~/libs/types/types";

type Properties = {
  document: DocumentListItem;
  owner: Collaborator;
};

// The offline list's tile: `DocumentTile`'s markup with a plain `<a>` (a
// full load, which the service worker answers with the shell; no router, no
// RSC request) and without the "…" menu, whose actions need the server.
const OfflineDocumentTile: FC<Properties> = ({ document, owner }) => {
  return (
    <li
      data-slot="document-tile"
      className="group/tile relative flex min-h-[140px] flex-col gap-2.5 rounded-[10px] border bg-background px-3.5 pt-3.5 pb-3 before:absolute before:inset-x-0 before:top-full before:h-px hover:border-foreground-300 hover:shadow-[0_4px_14px_var(--shadow-color)] has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 motion-safe:transition-[border-color,box-shadow,translate] motion-safe:duration-150 motion-safe:hover:-translate-y-px forced-colors:has-[a:focus-visible]:outline-2 forced-colors:has-[a:focus-visible]:outline-offset-2"
    >
      <div className="flex h-5 items-center gap-1.5">
        <Icon
          name="file"
          strokeWidth={1.8}
          className="size-4 shrink-0 text-foreground-400"
        />
        <a
          href={document.href}
          className="min-w-0 truncate text-[13.5px] font-medium outline-none after:absolute after:inset-0"
        >
          {document.title}
        </a>
      </div>
      <p
        data-slot="document-tile-excerpt"
        className="line-clamp-2 min-h-[37.5px] break-words text-[12.5px] leading-normal text-foreground-600"
      >
        {document.excerpt}
      </p>
      <UnsentChangesBadge documentId={document.id} className="self-start" />
      <div
        data-slot="document-tile-footer"
        className="mt-auto flex min-w-0 items-center gap-1.5"
      >
        {document.sharing === null ? (
          <CollaboratorAvatars collaborators={[owner]} />
        ) : (
          <>
            <SharedByLabel sharing={document.sharing} />
            <SharedBadge />
          </>
        )}
        <span className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground">
          {document.editedLabel}
        </span>
      </div>
    </li>
  );
};

export { OfflineDocumentTile };
