import { type FC, type ReactNode } from "react";

type Properties = {
  // "section": a row that is a region of its own, named by an h3 in `label`
  // (`labelledBy` is that h3's id); "li": a row of a list.
  as?: "div" | "li" | "section";
  id?: string;
  labelledBy?: string;
  // The row's name: an h3, a <label> for the control, or plain text.
  label: ReactNode;
  // A muted line under the label.
  hint?: ReactNode;
  // Drawn before the label: an avatar, a device icon.
  leading?: ReactNode;
  // The button, input or toggle on the right.
  control?: ReactNode;
  // Full width under the row: a form it expands, its status and alert lines.
  children?: ReactNode;
};

// A row of a settings card: label and hint on the left, the control on the
// right, a 1 px line above. Below the card's medium container width (28rem)
// the control goes under the label.
const SettingsRow: FC<Properties> = ({
  as: Tag = "div",
  id,
  labelledBy,
  label,
  hint,
  leading,
  control,
  children,
}) => {
  const hasControl =
    control !== undefined && control !== null && control !== false;

  return (
    <Tag
      id={id}
      aria-labelledby={labelledBy}
      className="flex scroll-mt-7 flex-col gap-4 border-t border-border px-5 py-4"
    >
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between @md:gap-6">
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="text-[13.5px] font-medium text-foreground">
              {label}
            </div>
            {hint !== undefined && (
              <div className="text-[13px] text-foreground-600">{hint}</div>
            )}
          </div>
        </div>
        {hasControl && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {control}
          </div>
        )}
      </div>
      {children}
    </Tag>
  );
};

export { SettingsRow };
