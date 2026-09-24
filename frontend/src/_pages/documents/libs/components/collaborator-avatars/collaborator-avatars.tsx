import { type FC } from "react";
import { AvatarTone } from "../../enums/enums";
import { type Collaborator } from "../../types/types";
import {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TONE_CLASS = {
  [AvatarTone.DARK]: "bg-primary text-primary-foreground",
  [AvatarTone.MEDIUM]: "bg-avatar-medium text-primary-foreground",
  [AvatarTone.LIGHT]: "bg-avatar-light text-foreground-700",
} satisfies Record<Collaborator["tone"], string>;

type Properties = {
  collaborators: readonly Collaborator[];
  // People beyond the avatars shown, drawn as a "+N" avatar.
  overflowCount?: number;
  // The ring takes the colour of what the avatars sit on: white by default,
  // the selected-row fill in a selected table row.
  isOnSelectedRow?: boolean;
};

// Overlapping 22px avatars with a 2px ring in the colour of the surface
// behind them, so each avatar looks cut out of the one it overlaps. The
// ring sits outside the box, so the design's 7px overlap of 26px boxes is a
// 3px overlap here. The static data holds initials, not names, and a screen
// reader spelling out "M K" says nothing, so the group is hidden from it.
const CollaboratorAvatars: FC<Properties> = ({
  collaborators,
  overflowCount = 0,
  isOnSelectedRow = false,
}) => {
  return (
    <AvatarGroup
      aria-hidden="true"
      className={cn(
        "shrink-0 -space-x-[3px]",
        isOnSelectedRow &&
          "*:data-[slot=avatar]:ring-row-selected *:data-[slot=avatar-group-count]:ring-row-selected",
      )}
    >
      {collaborators.map(({ initials, tone }) => (
        <Avatar key={initials} className="size-[22px] after:hidden">
          <AvatarFallback
            className={cn("text-[9.5px] font-medium", TONE_CLASS[tone])}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
      ))}
      {overflowCount > 0 && (
        <AvatarGroupCount className="size-[22px] text-[9.5px] font-medium text-foreground-600">
          +{overflowCount}
        </AvatarGroupCount>
      )}
    </AvatarGroup>
  );
};

export { CollaboratorAvatars };
