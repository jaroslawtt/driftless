import { type FC, type PropsWithChildren } from "react";
import { cn } from "~/libs/helpers/helpers";

type Properties = PropsWithChildren<{
  id: string;
  className?: string;
}>;

// The small uppercase label above each section ("Pinned", "Recently edited").
const SectionHeading: FC<Properties> = ({ id, className, children }) => {
  return (
    <h2
      id={id}
      className={cn(
        "text-[11px] font-medium tracking-[0.06em] text-subtle-foreground uppercase",
        className,
      )}
    >
      {children}
    </h2>
  );
};

export { SectionHeading };
