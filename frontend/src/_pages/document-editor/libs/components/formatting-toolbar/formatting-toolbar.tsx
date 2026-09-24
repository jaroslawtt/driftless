import { type FC } from "react";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

const TOOL_CLASS = "h-[30px] rounded-md text-foreground-600";
const LETTER_TOOL_CLASS = cn(TOOL_CLASS, "w-[30px] px-0 text-[13px]");

const ICON_TOOLS = [
  { label: "Bulleted list", icon: "bulletedList" },
  { label: "Checklist", icon: "checklist" },
  { label: "Quote", icon: "quote" },
  { label: "Link", icon: "link" },
] as const;

const ToolbarDivider: FC = () => {
  return <span aria-hidden="true" className="mx-1.5 h-[18px] w-px bg-border" />;
};

// The formatting controls of the design, none of which works yet: every one
// is marked unavailable. Bold is drawn pressed, as in the design, and says so
// with aria-pressed. A plain labelled group, not role="toolbar": that role
// promises arrow-key navigation between the controls, which there is no
// point building before they do anything.
const FormattingToolbar: FC = () => {
  return (
    <div
      role="group"
      aria-label="Formatting"
      className="flex h-11 shrink-0 items-center gap-0.5 border-b border-muted px-5"
    >
      <Button
        type="button"
        variant="ghost"
        aria-disabled="true"
        className={cn(
          TOOL_CLASS,
          "px-2.5 text-[12.5px] font-normal text-foreground-700",
        )}
      >
        Paragraph
      </Button>
      <ToolbarDivider />
      <Button
        type="button"
        variant="ghost"
        aria-label="Bold"
        aria-pressed="true"
        aria-disabled="true"
        className={cn(LETTER_TOOL_CLASS, "bg-muted font-bold text-foreground")}
      >
        B
      </Button>
      <Button
        type="button"
        variant="ghost"
        aria-label="Italic"
        aria-disabled="true"
        className={cn(LETTER_TOOL_CLASS, "font-normal italic")}
      >
        I
      </Button>
      <Button
        type="button"
        variant="ghost"
        aria-label="Underline"
        aria-disabled="true"
        className={cn(LETTER_TOOL_CLASS, "font-normal underline")}
      >
        U
      </Button>
      <ToolbarDivider />
      {ICON_TOOLS.map(({ label, icon }) => (
        <Button
          key={label}
          type="button"
          variant="ghost"
          aria-label={label}
          aria-disabled="true"
          className={cn(TOOL_CLASS, "w-[30px] px-0")}
        >
          <Icon name={icon} className="size-[15px]" />
        </Button>
      ))}
    </div>
  );
};

export { FormattingToolbar };
