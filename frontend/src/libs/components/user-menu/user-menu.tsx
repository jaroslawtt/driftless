"use client";
import Link from "next/link";
import { type ComponentProps, type FC, useEffect, useState } from "react";
import { Icon } from "../icon/icon";
import { SignOutButton } from "../sign-out-button/sign-out-button";
import { SignOutForm } from "../sign-out-form/sign-out-form";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { UserAvatar } from "~/libs/components/user-avatar/user-avatar";
import { AppRoute } from "~/libs/enums/enums";
import { ensureSessionMarker } from "~/libs/helpers/ensure-session-marker.helper";
import { getNameParts } from "~/libs/helpers/helpers";
import { refreshLastUser } from "~/libs/packages/local-copies/local-copies";
import {
  readOfflineAvailable,
  writeOfflineAvailable,
} from "~/libs/packages/offline-snapshots/offline-snapshots";
import {
  isThemeChoice,
  setThemeChoice,
  useThemeChoice,
} from "~/libs/packages/theme/theme";

type Properties = {
  // Whose local copies Sign out deletes (ADR-0014, decision 7).
  userId: string;
  fullName: string;
  email: string;
  // The version of the user's own avatar, null without one (ADR-0024,
  // decision 9): the picture, else the initials.
  avatarVersion: null | number;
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
  avatarVersion,
  signOutAction,
  sessionUserAction,
}) => {
  const { initials, shortName } = getNameParts(fullName);
  // The device's theme (ADR-0028); `null` until hydration: nothing checked.
  const themeChoice = useThemeChoice();

  // "Make available offline" (ADR-0023, decision 3): on unless the user
  // turned it off in this browser; the stored answer replaces the default
  // once read. Turning it off erases the user's snapshots.
  const [isOfflineAvailable, setIsOfflineAvailable] = useState(true);

  useEffect(() => {
    void refreshLastUser({ userId, email });
  }, [userId, email]);

  // Every page with the sidebar is an online open: the session's end goes
  // into the offline database, and the switch is read.
  useEffect(() => {
    let isCancelled = false;

    void ensureSessionMarker(userId);
    void readOfflineAvailable(userId).then((isAvailable) => {
      if (!isCancelled) {
        setIsOfflineAvailable(isAvailable);
      }
    });

    return (): void => {
      isCancelled = true;
    };
  }, [userId]);

  const changeOfflineAvailable = (isAvailable: boolean): void => {
    void writeOfflineAvailable(userId, isAvailable).then((isStored) => {
      if (isStored) {
        setIsOfflineAvailable(isAvailable);
      }
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-[9px] rounded-lg px-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-accent">
        <UserAvatar
          userId={userId}
          avatarVersion={avatarVersion}
          initials={initials}
          className="size-[26px]"
          fallbackClassName="bg-primary text-[10.5px] font-medium text-primary-foreground"
        />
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
        {/* The user's own account: password and sessions (ADR-0024). */}
        <DropdownMenuItem asChild>
          <Link href={AppRoute.SETTINGS}>
            <Icon name="settings" strokeWidth={1.8} className="size-4" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Theme</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={themeChoice ?? ""}
              onValueChange={(value) => {
                if (isThemeChoice(value)) {
                  setThemeChoice(value);
                }
              }}
            >
              <DropdownMenuRadioItem value="system">
                System
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuCheckboxItem
          checked={isOfflineAvailable}
          onCheckedChange={changeOfflineAvailable}
          onSelect={(event) => {
            event.preventDefault();
          }}
        >
          Make available offline
        </DropdownMenuCheckboxItem>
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
