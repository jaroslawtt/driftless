"use client";
import { type ComponentProps, type FC, useEffect } from "react";
import { SignOutButton } from "../sign-out-button/sign-out-button";
import { SignOutForm } from "../sign-out-form/sign-out-form";
import {
  Avatar,
  AvatarFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { getNameParts } from "~/libs/helpers/helpers";
import { refreshLastUser } from "~/libs/packages/local-copies/local-copies";

type Properties = {
  // Whose local copies Sign out deletes (ADR-0014, decision 7).
  userId: string;
  fullName: string;
  email: string;
  // The sign-out server action and the one that says whose session the
  // cookie holds (SignOutForm). They come from the page, so this shared
  // component does not import the users domain package.
  signOutAction: () => Promise<void>;
  sessionUserAction: ComponentProps<typeof SignOutForm>["sessionUserAction"];
};

// Sign-out lives in this menu. Selecting the item does not close the menu:
// closing can unmount the form before the browser submits it, so the select
// event is cancelled and the menu stays open, showing "Signing out…", until
// the action redirects. Before the form goes, SignOutForm warns about the
// user's unsent local copies and deletes them; its dialog opens over the
// open menu.
//
// The menu is on every page that draws the app's sidebar. Sign-in and
// sign-up write the signed-in user to the local copies' meta store, so the
// error page, which has no user, knows whose copies its Sign out deletes;
// the menu fills that entry when it is empty (a session from before the
// entry existed) and refreshes it for the same user, but never replaces
// another user's: a page drawn for an earlier user (Back, a tab left open)
// would name the wrong one.
const UserMenu: FC<Properties> = ({
  userId,
  fullName,
  email,
  signOutAction,
  sessionUserAction,
}) => {
  const { initials, shortName } = getNameParts(fullName);

  useEffect(() => {
    void refreshLastUser({ userId, email });
  }, [userId, email]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-[9px] rounded-lg px-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-accent">
        <Avatar aria-hidden="true" className="size-[26px] after:hidden">
          <AvatarFallback className="bg-primary text-[10.5px] font-medium text-primary-foreground">
            {initials}
          </AvatarFallback>
        </Avatar>
        <span className="truncate text-[12.5px] font-medium">{shortName}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-[13px] text-foreground">
            {fullName}
          </span>
          <span className="truncate font-normal">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <SignOutForm
          action={signOutAction}
          sessionUserAction={sessionUserAction}
          userId={userId}
        >
          <DropdownMenuItem
            asChild
            onSelect={(event) => {
              event.preventDefault();
            }}
          >
            <SignOutButton variant="ghost" className="w-full justify-start" />
          </DropdownMenuItem>
        </SignOutForm>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { UserMenu };
