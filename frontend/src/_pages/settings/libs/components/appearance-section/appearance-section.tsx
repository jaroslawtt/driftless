"use client";
import { PRODUCT_NAME } from "@shared/index";
import { type FC, useId } from "react";
import { SettingsCardId } from "../../constants/constants";
import { SettingsCard } from "../settings-card/settings-card";
import { RadioGroup, RadioGroupItem } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";
import {
  isThemeChoice,
  setThemeChoice,
  type ThemeChoice,
  useThemeChoice,
} from "~/libs/packages/theme/theme";

const THEME_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const satisfies readonly { value: ThemeChoice; label: string }[];

// The colours of each miniature page: tokens set the same in both themes
// (`--theme-preview-*`), so the Light tile stays light on a dark page.
const PREVIEW_TONES = {
  light: {
    ground: "bg-theme-preview-light-ground",
    surface: "bg-theme-preview-light-surface",
    line: "bg-theme-preview-light-line",
    accent: "bg-theme-preview-light-accent",
  },
  dark: {
    ground: "bg-theme-preview-dark-ground",
    surface: "bg-theme-preview-dark-surface",
    line: "bg-theme-preview-dark-line",
    accent: "bg-theme-preview-dark-accent",
  },
} as const;

type PreviewPageProperties = {
  tone: keyof typeof PREVIEW_TONES;
  className?: string;
};

// A page of the app in miniature: a sidebar, a title and lines of text.
const PreviewPage: FC<PreviewPageProperties> = ({ tone, className }) => {
  const colors = PREVIEW_TONES[tone];

  return (
    <div className={cn("absolute inset-0 flex", colors.ground, className)}>
      <div className={cn("flex w-[30%] flex-col gap-1.5 p-2", colors.surface)}>
        <span className={cn("h-1.5 w-3/4 rounded-full", colors.line)} />
        <span className={cn("h-1.5 w-1/2 rounded-full", colors.line)} />
        <span className={cn("h-1.5 w-2/3 rounded-full", colors.line)} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        <span className={cn("h-2 w-1/2 rounded-full", colors.accent)} />
        <span className={cn("h-1.5 w-full rounded-full", colors.line)} />
        <span className={cn("h-1.5 w-5/6 rounded-full", colors.line)} />
        <span className={cn("h-1.5 w-2/3 rounded-full", colors.line)} />
      </div>
    </div>
  );
};

// The picture of one choice; System is the light page with its right half
// dark. A picture only: the tile's label names the choice.
const ThemePreview: FC<{ value: ThemeChoice }> = ({ value }) => {
  return (
    <div
      aria-hidden="true"
      className="relative h-[76px] overflow-hidden rounded-md border border-border"
    >
      {value === "dark" ? (
        <PreviewPage tone="dark" />
      ) : (
        <PreviewPage tone="light" />
      )}
      {value === "system" && (
        <PreviewPage tone="dark" className="[clip-path:inset(0_0_0_50%)]" />
      )}
    </div>
  );
};

// The Appearance card of /settings (ADR-0028, decisions 2 and 5): the
// device's theme, System by default, as three preview tiles Light, Dark and
// System, one radio group named by the card's heading (the arrow keys move
// the choice, Radix's roving focus). The choice is this browser's, kept in
// localStorage, never the account's. Before hydration the store answers
// `null`, so no tile is checked and the server's HTML equals the first
// client render.
const AppearanceSection: FC = () => {
  const headingId = useId();
  const choice = useThemeChoice();

  return (
    <SettingsCard
      id={SettingsCardId.APPEARANCE}
      title="Appearance"
      headingId={headingId}
      // A string, not JSX text: Turbopack dropped the space after
      // {PRODUCT_NAME} in a fragment passed as a prop.
      description={`Choose how ${PRODUCT_NAME} looks on this device. System follows your device's light or dark setting.`}
    >
      <div className="border-t border-border px-5 py-4">
        <RadioGroup
          aria-labelledby={headingId}
          value={choice ?? ""}
          onValueChange={(value) => {
            if (isThemeChoice(value)) {
              setThemeChoice(value);
            }
          }}
          className="grid grid-cols-1 gap-3 @sm:grid-cols-3"
        >
          {THEME_OPTIONS.map((option) => {
            const id = `${headingId}-${option.value}`;

            return (
              <label
                key={option.value}
                htmlFor={id}
                className="flex cursor-pointer flex-col gap-2.5 rounded-lg border border-border p-2 transition-colors hover:bg-muted/50 has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[[data-state=checked]]:border-primary"
              >
                <ThemePreview value={option.value} />
                <span className="flex items-center gap-2 px-1 pb-0.5 text-[13px] font-medium">
                  <RadioGroupItem id={id} value={option.value} />
                  {option.label}
                </span>
              </label>
            );
          })}
        </RadioGroup>
      </div>
    </SettingsCard>
  );
};

export { AppearanceSection };
