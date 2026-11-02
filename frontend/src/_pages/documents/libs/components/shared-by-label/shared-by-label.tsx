import { type FC } from "react";
import { DOCUMENT_ROLE_LABELS } from "../../constants/constants";
import { type DocumentListItemSharing } from "../../types/types";
import { CollaboratorAvatars } from "~/libs/components/components";
import { AvatarTone } from "~/libs/enums/enums";
import { cn, getNameParts } from "~/libs/helpers/helpers";

type CommonProperties = {
  sharing: NonNullable<DocumentListItemSharing>;
  className?: string;
};

// "full" draws the owner's avatar and "<email> · <role>"; "avatar" only the
// avatar, for the card view's tile (ADR-0015, ticket
// documents-redesign/01), whose room is 190px: the email and the role are
// then in the avatar's `title` (a hint for the mouse) and in the hidden
// text, which both variants share. Only "full" has `isOnSelectedRow`: the
// tile is never on a selected row, so the prop does not exist there.
type Properties = CommonProperties &
  (
    | {
        variant?: "full";
        // The avatar's ring takes the selected-row fill in a selected table
        // row.
        isOnSelectedRow?: boolean;
      }
    | { variant: "avatar"; isOnSelectedRow?: never }
  );

// Who shared a document with the user and what the user may do in it: the
// owner's avatar (their initials, mid grey, so it differs from the user's
// near-black one at a glance; ADR-0013, decision 4), then
// "ada@example.com · Can edit". A long email is cut, the avatar and the
// role never are. A screen reader hears one hidden text, "Shared by Ada
// Lovelace, ada@example.com, Can edit", instead of the drawn pieces: the
// avatar is hidden from it, so the owner's name is said here, and the
// accessible name trims each piece of text, so a hidden ", " between them
// would still read "ada@example.com,Can edit".
const SharedByLabel: FC<Properties> = (properties) => {
  const { sharing, className } = properties;
  const role = DOCUMENT_ROLE_LABELS[sharing.role];
  const { initials } = getNameParts(sharing.ownerFullName);
  const hiddenText = `Shared by ${sharing.ownerFullName}, ${sharing.ownerEmail}, ${role}`;

  if (properties.variant === "avatar") {
    return (
      <span className={cn("flex min-w-0 items-center", className)}>
        <span className="sr-only">{hiddenText}</span>
        <span
          aria-hidden="true"
          title={`${sharing.ownerFullName} · ${sharing.ownerEmail} · ${role}`}
          className="flex"
        >
          <CollaboratorAvatars
            collaborators={[{ initials, tone: AvatarTone.MEDIUM }]}
          />
        </span>
      </span>
    );
  }

  return (
    <span className={cn("flex min-w-0 items-center", className)}>
      <span className="sr-only">{hiddenText}</span>
      <span aria-hidden="true" className="flex min-w-0 items-center gap-2">
        <CollaboratorAvatars
          collaborators={[{ initials, tone: AvatarTone.MEDIUM }]}
          isOnSelectedRow={properties.isOnSelectedRow ?? false}
        />
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate">{sharing.ownerEmail}</span>
          <span>·</span>
          <span className="shrink-0">{role}</span>
        </span>
      </span>
    </span>
  );
};

export { SharedByLabel };
