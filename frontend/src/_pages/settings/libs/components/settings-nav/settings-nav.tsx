import Link from "next/link";
import { type FC } from "react";
import { Icon } from "~/libs/components/components";
import { AppRoute } from "~/libs/enums/enums";

const NAV_ITEM_CLASS =
  "flex h-[34px] items-center gap-[9px] rounded-lg px-2.5 text-[13px] transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

// The sidebar's section on /settings: back to the documents, and the page on
// screen.
const SettingsNav: FC = () => {
  return (
    <nav aria-label="Settings">
      <ul className="flex flex-col gap-px">
        <li>
          <Link
            href={AppRoute.ROOT}
            className={`${NAV_ITEM_CLASS} text-foreground-700 hover:bg-sidebar-accent hover:text-foreground`}
          >
            <Icon name="file" strokeWidth={1.8} className="size-[15px]" />
            All documents
          </Link>
        </li>
        <li>
          <Link
            href={AppRoute.SETTINGS}
            aria-current="page"
            className={`${NAV_ITEM_CLASS} bg-sidebar-accent font-medium text-foreground`}
          >
            <Icon name="settings" strokeWidth={1.8} className="size-[15px]" />
            Settings
          </Link>
        </li>
      </ul>
    </nav>
  );
};

export { SettingsNav };
