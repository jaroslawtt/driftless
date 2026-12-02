import { type FC, type ReactNode } from "react";

type Properties = {
  children: ReactNode;
};

// The last strip of a settings card: a line above, a muted ground, text on
// the left and actions on the right (the Profile card's unsaved changes, the
// Sessions card's count).
const SettingsCardFooter: FC<Properties> = ({ children }) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-b-[11px] border-t border-border bg-muted/50 px-5 py-3 text-[13px] text-foreground-600">
      {children}
    </div>
  );
};

export { SettingsCardFooter };
