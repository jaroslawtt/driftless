import { type FC } from "react";
import { type PendingDraft } from "../helpers/helpers";
import { Icon } from "~/libs/components/components";
import { getNewDocumentPath } from "~/libs/helpers/helpers";

type Properties = {
  draft: PendingDraft;
};

// A draft that waits for the network to be created (ADR-0023, decision 9):
// a tile with a plain `<a>` to its offline page, marked "Not created yet".
// The link keeps the draft's place, so it is still created in its space.
const OfflineDraftTile: FC<Properties> = ({ draft }) => {
  return (
    <li
      data-slot="document-tile"
      className="group/tile relative flex min-h-[140px] flex-col gap-2.5 rounded-[10px] border bg-background px-3.5 pt-3.5 pb-3 hover:border-foreground-300 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 forced-colors:has-[a:focus-visible]:outline-2 forced-colors:has-[a:focus-visible]:outline-offset-2"
    >
      <div className="flex h-5 items-center gap-1.5">
        <Icon
          name="file"
          strokeWidth={1.8}
          className="size-4 shrink-0 text-foreground-400"
        />
        <a
          href={getNewDocumentPath(draft.draftId, draft.place)}
          className="min-w-0 truncate text-[13.5px] font-medium outline-none after:absolute after:inset-0"
        >
          {draft.title}
        </a>
      </div>
      <span className="self-start rounded-md border px-1.5 py-0.5 text-xs text-foreground-600">
        Not created yet
      </span>
    </li>
  );
};

export { OfflineDraftTile };
