import { type FC } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "~/libs/components/ui/ui";
import { cn, getAvatarUrl } from "~/libs/helpers/helpers";

type Properties = {
  userId: string;
  // The version of the user's avatar, null without one.
  avatarVersion: null | number;
  initials: string;
  className?: string;
  fallbackClassName?: string;
};

// A user's avatar (ADR-0024, decision 9): the picture when there is one and
// it loads, else the initials, as before avatars existed. Radix shows the
// initials until the picture has loaded and keeps them when it fails (no
// network, a 404, a refused session), so nothing breaks and no broken image
// is drawn. Hidden from screen readers: the name beside it says who it is.
const UserAvatar: FC<Properties> = ({
  userId,
  avatarVersion,
  initials,
  className,
  fallbackClassName,
}) => {
  return (
    <Avatar aria-hidden="true" className={cn("after:hidden", className)}>
      {avatarVersion !== null && (
        <AvatarImage src={getAvatarUrl(userId, avatarVersion)} alt="" />
      )}
      <AvatarFallback className={fallbackClassName}>{initials}</AvatarFallback>
    </Avatar>
  );
};

export { UserAvatar };
