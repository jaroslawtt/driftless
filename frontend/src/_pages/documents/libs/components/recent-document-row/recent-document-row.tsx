import { type FC } from "react";
import { type RecentDocument } from "../../types/types";
import { CollaboratorAvatars } from "../collaborator-avatars/collaborator-avatars";
import { Icon } from "../icon/icon";

type Properties = {
  document: RecentDocument;
};

const RecentDocumentRow: FC<Properties> = ({ document }) => {
  return (
    <li className="flex h-[58px] items-center gap-3.5 border-b border-muted px-4 last:border-b-0">
      <Icon
        name="file"
        strokeWidth={1.8}
        className="size-4 shrink-0 text-subtle-foreground"
      />
      <span className="w-[210px] shrink-0 truncate text-[13.5px] font-medium">
        {document.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">
        {document.activity}
      </span>
      <CollaboratorAvatars collaborators={document.collaborators} />
      <span className="w-[78px] shrink-0 text-right text-xs text-subtle-foreground">
        {document.editedLabel}
      </span>
    </li>
  );
};

export { RecentDocumentRow };
