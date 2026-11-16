import { type FC } from "react";
import { type MentionCandidate } from "../../helpers/comment-mentions.helper";
import { type MentionCandidates } from "../../hooks/use-mention-candidates.hook";
import { PopoverContent } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  listboxId: string;
  candidates: MentionCandidates;
  activeIndex: number;
  getOptionId: (candidate: MentionCandidate) => string;
  onActivate: (index: number) => void;
  onChoose: (candidate: MentionCandidate) => void;
};

// The picker's list under a comment field (ADR-0021, decision 5): a Radix
// popover hung under the field, as the editor's "/" menu is. Focus stays in
// the text — the popover neither takes it on open nor moves it on close —
// and a press anywhere in the list keeps it there, so the keys go on
// reaching the field. Each person is an option named by the full name only:
// `mentionable` has no email.
const CommentMentionList: FC<Properties> = ({
  listboxId,
  candidates,
  activeIndex,
  getOptionId,
  onActivate,
  onChoose,
}) => {
  const items = candidates.status === "ready" ? candidates.items : [];

  return (
    <PopoverContent
      role="presentation"
      align="start"
      side="bottom"
      sideOffset={4}
      collisionPadding={8}
      className="max-h-[min(14rem,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) min-w-48 gap-0 overflow-y-auto p-1"
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
      }}
      onInteractOutside={(event) => {
        // The field keeps focus while the list is open: a click in it moves
        // the caret, which closes the list by itself once the caret leaves
        // the "@word".
        if (
          event.target instanceof Element &&
          event.target.closest("[data-mention-field]") !== null
        ) {
          event.preventDefault();
        }
      }}
    >
      <div role="listbox" id={listboxId} aria-label="People to mention">
        {items.map((candidate, index) => {
          const isActive = index === activeIndex;

          return (
            <div
              key={candidate.id}
              id={getOptionId(candidate)}
              role="option"
              aria-selected={isActive}
              className={cn(
                "flex cursor-default items-center rounded-md px-1.5 py-1 text-sm outline-hidden select-none",
                isActive && "bg-accent text-accent-foreground",
              )}
              onMouseMove={() => {
                onActivate(index);
              }}
              onClick={() => {
                onChoose(candidate);
              }}
            >
              <span className="truncate">{candidate.fullName}</span>
            </div>
          );
        })}
      </div>
      {candidates.status === "loading" && (
        <p className="px-1.5 py-1 text-sm text-foreground-600">Searching…</p>
      )}
      {candidates.status === "error" && (
        <p className="px-1.5 py-1 text-sm text-foreground-600">
          Couldn&apos;t load people. Keep typing to try again.
        </p>
      )}
      {candidates.status === "ready" && items.length === 0 && (
        <p className="px-1.5 py-1 text-sm text-foreground-600">No one found</p>
      )}
    </PopoverContent>
  );
};

export { CommentMentionList };
