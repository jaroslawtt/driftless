import Link from "next/link";
import { type FC } from "react";
import { SIDEBAR_NAV_ITEMS } from "../../constants/constants";
import { DisabledLink } from "../disabled-link/disabled-link";
import { Icon } from "../icon/icon";
import { UserMenu } from "../user-menu/user-menu";
import { Button, Input, Label } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  fullName: string;
  email: string;
};

const SEARCH_INPUT_ID = "document-search";

const NAV_ITEM_CLASS =
  "flex h-[34px] items-center gap-[9px] rounded-lg px-2.5 text-[13px] transition-colors";

// Static apart from the footer: "New document" and search do nothing yet, and
// only "All documents" has a page. The design's "Spaces" section is left out.
const DocumentsSidebar: FC<Properties> = ({ fullName, email }) => {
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

      <Button
        type="button"
        className="mb-2.5 h-9 w-full gap-[7px] text-[13.5px]"
      >
        <Icon name="plus" strokeWidth={2.2} className="size-3.5" />
        New document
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
          className="h-9 border-border bg-background pr-3 pl-[31px] text-[13px] md:text-[13px]"
        />
      </search>

      <nav aria-label="Documents">
        <ul className="flex flex-col gap-px">
          {SIDEBAR_NAV_ITEMS.map((item) => {
            const content = (
              <>
                <Icon
                  name={item.icon}
                  strokeWidth={1.8}
                  className="size-[15px] shrink-0"
                />
                {item.label}
                {item.count !== null && (
                  <span
                    className={cn(
                      "ml-auto text-xs",
                      item.isActive
                        ? "text-foreground-600"
                        : "text-muted-foreground",
                    )}
                  >
                    {item.count}
                  </span>
                )}
              </>
            );

            return (
              <li key={item.label}>
                {item.href === null ? (
                  <DisabledLink
                    className={cn(NAV_ITEM_CLASS, "text-foreground-700")}
                  >
                    {content}
                  </DisabledLink>
                ) : (
                  <Link
                    href={item.href}
                    aria-current={item.isActive ? "page" : undefined}
                    className={cn(
                      NAV_ITEM_CLASS,
                      "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      item.isActive
                        ? "bg-sidebar-accent font-medium text-foreground"
                        : "text-foreground-700 hover:bg-sidebar-accent hover:text-foreground",
                    )}
                  >
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-auto border-t border-sidebar-border pt-2.5">
        <UserMenu fullName={fullName} email={email} />
      </div>
    </aside>
  );
};

export { DocumentsSidebar };
