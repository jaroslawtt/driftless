import { type FC } from "react";
import { DOCUMENT_ROLE_LABELS } from "../../constants/constants";
import { type DocumentListItemSharing } from "../../types/types";
import { CollaboratorAvatars } from "~/libs/components/components";
import { AvatarTone } from "~/libs/enums/enums";
import { cn, getNameParts } from "~/libs/helpers/helpers";

type Properties = {
  sharing: NonNullable<DocumentListItemSharing>;
  className?: string;
};

// Who shared a document with the user and what the user may do in it, for
// the card view's tile and the "Recent" strip, whose room is 190px (ADR-0015,
// tickets documents-redesign/01 and 03): only the owner's avatar (their
// initials, mid grey, so it differs from the user's near-black one at a
// glance; ADR-0013, decision 4; their picture when they have an avatar,
// ADR-0024, decision 10), with "<name> · <email> · <role>" in its
// `title` (a hint for the mouse). A screen reader hears one hidden text,
// "Shared by Ada Lovelace, ada@example.com, Can edit": the avatar is hidden
// from it, so the owner's name is said here, and the accessible name trims
// each piece of text, so a hidden ", " between pieces would still read
// "ada@example.com,Can edit". The table draws the owner and the role in
// columns of their own (ticket documents-redesign/04), so the label has no
// wide form.
const SharedByLabel: FC<Properties> = ({ sharing, className }) => {
  const role = DOCUMENT_ROLE_LABELS[sharing.role];
  const { initials } = getNameParts(sharing.ownerFullName);

  return (
    <span className={cn("flex min-w-0 items-center", className)}>
      <span className="sr-only">
        {`Shared by ${sharing.ownerFullName}, ${sharing.ownerEmail}, ${role}`}
      </span>
      <span
        aria-hidden="true"
        title={`${sharing.ownerFullName} · ${sharing.ownerEmail} · ${role}`}
        className="flex"
      >
        <CollaboratorAvatars
          collaborators={[
            { avatar: sharing.ownerAvatar, initials, tone: AvatarTone.MEDIUM },
          ]}
        />
      </span>
    </span>
  );
};

export { SharedByLabel };
