import Link from "next/link";
import { type FC, type PropsWithChildren, type ReactNode } from "react";
import { AppRoute } from "~/libs/enums/enums";
import { cn } from "~/libs/helpers/helpers";

type Properties = PropsWithChildren<{
  aside?: ReactNode;
  asideLabel?: string;
}>;

const AuthLayout: FC<Properties> = ({ aside, asideLabel, children }) => {
  return (
    <div className="flex min-h-svh">
      <div
        className={cn(
          "flex min-h-svh flex-1 flex-col p-10",
          // макет 1280px: форма держит 768px, полоса забирает остаток и растёт
          aside && "lg:w-[768px] lg:flex-none lg:shrink-0",
        )}
      >
        <Link
          href={AppRoute.ROOT}
          className="flex w-fit items-center gap-2.5 rounded-md opacity-100 transition-opacity outline-none hover:opacity-70 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span
            aria-hidden
            className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M4 7h16" />
              <path d="M4 12h10" />
              <path d="M4 17h7" />
            </svg>
          </span>
          <span className="text-sm font-semibold tracking-tight">Syncpad</span>
        </Link>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-90 max-w-full">{children}</div>
        </main>
      </div>
      {/* Имя нужно уже сейчас: по ADR-0003 свою полосу тем же слотом получит и
          sign-in, и два безымянных aside-ландмарка станут неразличимы. */}
      {aside ? (
        <aside
          aria-label={asideLabel}
          className="hidden flex-1 border-l bg-muted p-12 lg:flex"
        >
          {aside}
        </aside>
      ) : null}
    </div>
  );
};

export { AuthLayout };
