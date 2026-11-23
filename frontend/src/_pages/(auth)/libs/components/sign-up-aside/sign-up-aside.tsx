import { PRODUCT_NAME } from "@shared/index";
import { type FC } from "react";
import { ASIDE_SHELL } from "../../constants/constants";
import { cn } from "~/libs/helpers/helpers";

const POINTS = [
  {
    title: "Live cursors",
    description: "See who is writing, and where, as it happens.",
  },
  {
    title: "Works offline",
    description: "Keep writing on a bad connection; edits merge on reconnect.",
  },
  {
    title: "Full history",
    description: "Every version is kept, so nothing is ever overwritten.",
  },
] as const;

// The strip's ground is --muted. Each circle is 3:1 or more against it and its
// initials 4.5:1 or more against the circle, in both themes (the figures are
// pairs of theme-contrast.test.ts). --avatar-light is too faint for a circle
// on that ground, so the third one has a token of its own.
const AVATARS = [
  { background: "bg-primary", initials: "MK", text: "text-primary-foreground" },
  {
    background: "bg-avatar-medium",
    initials: "AL",
    text: "text-primary-foreground",
  },
  {
    background: "bg-avatar-mid",
    initials: "IV",
    text: "text-avatar-mid-foreground",
  },
] as const;

const SignUpAside: FC = () => {
  return (
    <aside aria-label={`Why ${PRODUCT_NAME}`} className={ASIDE_SHELL}>
      <div className="flex flex-1 flex-col justify-center gap-6">
        <h2 className="font-serif text-[26px] leading-[1.3] font-semibold tracking-[-0.015em]">
          Notes that stay in sync while your team types.
        </h2>
        {/* gap между пунктами и до подписи под аватарами в макете не заданы — подобраны */}
        <ul className="flex flex-col gap-4">
          {POINTS.map(({ description, title }) => (
            <li key={title} className="flex gap-[11px]">
              <svg
                aria-hidden
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mt-[2px] shrink-0"
              >
                <path d="M4 12.5l5 5L20 6.5" />
              </svg>
              <div>
                <p className="text-[13.5px] font-medium">{title}</p>
                <p className="text-[13px] leading-[1.5] text-muted-foreground">
                  {description}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-3 pt-1">
          <div aria-hidden className="flex items-center">
            {AVATARS.map(({ background, initials, text }, index) => (
              <span
                key={initials}
                className={cn(
                  "flex size-[26px] shrink-0 items-center justify-center rounded-full text-[10px] font-medium ring-2 ring-muted",
                  background,
                  text,
                  index > 0 && "-ml-[7px]",
                )}
              >
                {initials}
              </span>
            ))}
          </div>
          <p className="text-[12.5px] text-muted-foreground">
            Used by small teams who write together every day.
          </p>
        </div>
      </div>
    </aside>
  );
};

export { SignUpAside };
