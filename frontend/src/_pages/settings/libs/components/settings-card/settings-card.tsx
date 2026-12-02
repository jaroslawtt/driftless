import { type FC, type ReactNode, type Ref, useId } from "react";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  // The anchor the table of contents links to.
  id: string;
  title: string;
  // Under the title; a card without one shows no header (see `tone`).
  description?: ReactNode;
  // "danger": the light red frame of the Delete account card, whose own row
  // says everything, so its title is read by screen readers only and the
  // card shows no header.
  tone?: "danger" | "default";
  // For a card that moves focus to its heading when the control that had it
  // goes (a removed row).
  headingRef?: Ref<HTMLHeadingElement>;
  // The heading's id, for a control inside named by it (Appearance's radio
  // group); one of its own otherwise.
  headingId?: string;
  children: ReactNode;
};

// One card of /settings: a region named by its h2, a one-line description,
// then rows (`SettingsRow`) and an optional `SettingsCardFooter`, each drawing
// its own top line. Focusable (tabIndex -1) so the table of contents can move
// focus to it; `@container` so a row lays itself out by the card's width.
const SettingsCard: FC<Properties> = ({
  id,
  title,
  description,
  tone = "default",
  headingRef,
  headingId: givenHeadingId,
  children,
}) => {
  const ownHeadingId = useId();
  const headingId = givenHeadingId ?? ownHeadingId;
  const isDanger = tone === "danger";

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      tabIndex={-1}
      className={cn(
        "@container relative scroll-mt-7 rounded-[12px] border bg-card text-card-foreground outline-none",
        // The first row draws no top line under a header that is not shown.
        isDanger
          ? "border-destructive/30 [&>h2+*]:border-t-0"
          : "border-border",
      )}
    >
      {isDanger ? (
        <h2
          id={headingId}
          ref={headingRef}
          tabIndex={headingRef === undefined ? undefined : -1}
          className="sr-only"
        >
          {title}
        </h2>
      ) : (
        <div className="flex flex-col gap-1 px-5 py-4">
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={headingRef === undefined ? undefined : -1}
            className="text-sm font-semibold outline-none"
          >
            {title}
          </h2>
          {description !== undefined && (
            <p className="text-[13px] text-foreground-600">{description}</p>
          )}
        </div>
      )}
      {children}
    </section>
  );
};

export { SettingsCard };
