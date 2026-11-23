import { PRODUCT_NAME } from "@shared/index";
("use client");
import { type FC, useId } from "react";
import { Label, RadioGroup, RadioGroupItem } from "~/libs/components/ui/ui";
import {
  isThemeChoice,
  setThemeChoice,
  type ThemeChoice,
  useThemeChoice,
} from "~/libs/packages/theme/theme";

const THEME_OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const satisfies readonly { value: ThemeChoice; label: string }[];

// The "Appearance" section of /settings (ADR-0028, decisions 2 and 5): the
// device's theme, System by default. The choice is this browser's, kept in
// localStorage, never the account's. Before hydration the store answers
// `null`, so no option is checked and the server's HTML equals the first
// client render.
const AppearanceSection: FC = () => {
  const headingId = useId();
  const choice = useThemeChoice();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-[15px] font-semibold">
          Appearance
        </h2>
        <p className="text-[13px] text-foreground-600">
          Choose how {PRODUCT_NAME} looks on this device. System follows your
          device&apos;s light or dark setting.
        </p>
      </div>
      <RadioGroup
        aria-labelledby={headingId}
        value={choice ?? ""}
        onValueChange={(value) => {
          if (isThemeChoice(value)) {
            setThemeChoice(value);
          }
        }}
        className="w-fit"
      >
        {THEME_OPTIONS.map((option) => {
          const id = `${headingId}-${option.value}`;

          return (
            <div key={option.value} className="flex items-center gap-2">
              <RadioGroupItem id={id} value={option.value} />
              <Label htmlFor={id} className="text-[13px] font-normal">
                {option.label}
              </Label>
            </div>
          );
        })}
      </RadioGroup>
    </section>
  );
};

export { AppearanceSection };
