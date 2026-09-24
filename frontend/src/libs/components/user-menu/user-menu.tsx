"use client";
import { type FC } from "react";
import { SignOutButton } from "../sign-out-button/sign-out-button";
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

type Properties = {
  fullName: string;
  email: string;
  // The sign-out server action. It comes from the page, so this shared
  // component does not import the users domain package.
  signOutAction: () => Promise<void>;
};

// Sign-out lives in this menu. Selecting the item does not close the menu:
// closing can unmount the form before the browser submits it, so the select
// event is cancelled and the menu stays open, showing "Signing out…", until
// the action redirects.
const UserMenu: FC<Properties> = ({ fullName, email, signOutAction }) => {
  const { initials, shortName } = getNameParts(fullName);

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
        <form action={signOutAction}>
          <DropdownMenuItem
            asChild
            onSelect={(event) => {
              event.preventDefault();
            }}
          >
            <SignOutButton variant="ghost" className="w-full justify-start" />
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { UserMenu };
