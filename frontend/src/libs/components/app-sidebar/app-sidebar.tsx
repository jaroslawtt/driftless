import Link from "next/link";
import { type ComponentProps, type FC, type PropsWithChildren } from "react";
import { Icon } from "../icon/icon";
import { Button, Input, Label } from "../ui/ui";
import { UserMenu } from "../user-menu/user-menu";
import { getNewDocumentPath } from "~/libs/helpers/helpers";

type Properties = PropsWithChildren<{
  fullName: string;
  email: string;
  signOutAction: ComponentProps<typeof UserMenu>["signOutAction"];
}>;

const SEARCH_INPUT_ID = "document-search";

// The sidebar every signed-in screen shares: logo, "New document", search,
// the screen's own section (children), and the signed-in user with the
// sign-out menu in the footer. "New document" opens a blank document. The
// sidebar is a server component rendered with every page (no layout keeps
// it), so each navigation draws the link with a new draft id. Search
// does nothing yet, so it is marked unavailable and read-only, so it does
// not take text it would ignore.
const AppSidebar: FC<Properties> = ({
  fullName,
  email,
  signOutAction,
  children,
}) => {
  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-foreground">
      <div className="flex items-center gap-[9px] px-1.5 pt-1 pb-4">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Icon name="logo" strokeWidth={2.2} className="size-[13px]" />
        </span>
        <span className="text-sm font-semibold tracking-[-0.01em]">
          Syncpad
        </span>
      </div>

      {/* The ring token (2.6:1) is under the 3:1 a focus indicator needs
          against the sidebar; foreground-600 with an offset clears it. */}
      <Button
        asChild
        className="mb-2.5 h-9 w-full gap-[7px] text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground-600"
      >
        {/* A fresh draft id on every render of the sidebar, so the link on
            a draft's own page leads to another draft (getNewDocumentPath). */}
        <Link href={getNewDocumentPath(crypto.randomUUID())}>
          <Icon name="plus" strokeWidth={2.2} className="size-3.5" />
          New document
        </Link>
      </Button>

      <search className="relative mb-[18px]">
        <Label htmlFor={SEARCH_INPUT_ID} className="sr-only">
          Search documents
        </Label>
        <Icon
          name="search"
          className="pointer-events-none absolute top-[11px] left-2.5 size-3.5 text-muted-foreground"
        />
        <Input
          id={SEARCH_INPUT_ID}
          type="search"
          placeholder="Search"
          aria-disabled="true"
          readOnly
          className="h-9 border-border bg-background pr-3 pl-[31px] text-[13px] md:text-[13px]"
        />
      </search>

      {children}

      <div className="mt-auto border-t border-sidebar-border pt-2.5">
        <UserMenu
          fullName={fullName}
          email={email}
          signOutAction={signOutAction}
        />
      </div>
    </aside>
  );
};

export { AppSidebar };
