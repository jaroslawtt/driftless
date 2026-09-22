import Link from "next/link";
import { type FC, type PropsWithChildren } from "react";
import { AppRoute } from "~/libs/enums/enums";

type Properties = PropsWithChildren;

const AuthLayout: FC<Properties> = ({ children }) => {
  return (
    <div className="flex min-h-svh flex-col p-10">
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
  );
};

export { AuthLayout };
