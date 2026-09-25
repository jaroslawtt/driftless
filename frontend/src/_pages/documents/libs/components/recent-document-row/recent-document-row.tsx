import Link from "next/link";
import { type FC } from "react";
import { type DocumentListItem } from "../../types/types";
import { CollaboratorAvatars, Icon } from "~/libs/components/components";
import { type Collaborator } from "~/libs/types/types";

type Properties = {
  document: DocumentListItem;
  owner: Collaborator;
};

// One row of "Recently edited". The title is the link, and its ::after
// stretches over the whole row, so the row is one click target while a
// screen reader hears one link; the row shows the link's keyboard focus as
// its own ring. Where the design has the latest activity, the row shows the
// document's first lines: there is no activity history yet. The one avatar
// is the owner's, the only person who can open a document for now.
const RecentDocumentRow: FC<Properties> = ({ document, owner }) => {
  return (
    <li className="relative flex h-[58px] items-center gap-3.5 border-b border-muted px-4 transition-colors last:border-b-0 hover:bg-muted/50 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset">
      <Icon
        name="file"
        strokeWidth={1.8}
        className="size-4 shrink-0 text-foreground-400"
      />
      <Link
        href={document.href}
        className="w-[210px] shrink-0 truncate text-[13.5px] font-medium outline-none after:absolute after:inset-0"
      >
        {document.title}
      </Link>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">
        {document.excerpt}
      </span>
      <CollaboratorAvatars collaborators={[owner]} />
      <span className="w-[96px] shrink-0 text-right text-xs text-muted-foreground">
        {document.editedLabel}
      </span>
    </li>
  );
};

export { RecentDocumentRow };
