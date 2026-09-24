import { type FC } from "react";
import { AvatarTone } from "../../enums/enums";
import { type Collaborator } from "../../types/types";
import { Avatar, AvatarFallback, AvatarGroup } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TONE_CLASS = {
  [AvatarTone.DARK]: "bg-primary text-primary-foreground",
  [AvatarTone.MEDIUM]: "bg-avatar-medium text-primary-foreground",
  [AvatarTone.LIGHT]: "bg-avatar-light text-foreground-700",
} satisfies Record<Collaborator["tone"], string>;

type Properties = {
  collaborators: readonly Collaborator[];
};

// Overlapping 22px avatars with a 2px ring in the card's own colour. The
// ring sits outside the box, so the design's 7px overlap of 26px boxes is a
// 3px overlap here. The static data holds initials, not names, and a screen
// reader spelling out "M K" says nothing, so the group is hidden from it.
const CollaboratorAvatars: FC<Properties> = ({ collaborators }) => {
  return (
    <AvatarGroup aria-hidden="true" className="shrink-0 -space-x-[3px]">
      {collaborators.map(({ initials, tone }) => (
        <Avatar key={initials} className="size-[22px] after:hidden">
          <AvatarFallback
            className={cn("text-[9.5px] font-medium", TONE_CLASS[tone])}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
      ))}
    </AvatarGroup>
  );
};

export { CollaboratorAvatars };
