import Link from "next/link";
import { type FC } from "react";
import { SIDEBAR_NAV_ITEMS } from "../../constants/constants";
import { AppSidebar, DisabledLink, Icon } from "~/libs/components/components";
import { cn } from "~/libs/helpers/helpers";
import { userSignOutAction } from "~/packages/users/users";

type Properties = {
  fullName: string;
  email: string;
  // How many documents the user has in all, next to "All documents".
  documentCount: number;
};

const NAV_ITEM_CLASS =
  "flex h-[34px] items-center gap-[9px] rounded-lg px-2.5 text-[13px] transition-colors";

// The shared sidebar with the Documents navigation: only "All documents" has
// a page. The design's "Spaces" section is left out.
const DocumentsSidebar: FC<Properties> = ({
  fullName,
  email,
  documentCount,
}) => {
  return (
    <AppSidebar
      fullName={fullName}
      email={email}
      signOutAction={userSignOutAction}
    >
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
                {item.showsDocumentCount && (
                  <>
                    {/* A screen reader would read the label and the number
                        as one word ("All documents12"); the hidden comma
                        makes it "All documents, 12". */}
                    <span className="sr-only">, </span>
                    <span
                      className={cn(
                        "ml-auto text-xs",
                        item.isActive
                          ? "text-foreground-600"
                          : "text-muted-foreground",
                      )}
                    >
                      {documentCount}
                    </span>
                  </>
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
    </AppSidebar>
  );
};

export { DocumentsSidebar };
