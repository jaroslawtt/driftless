"use client";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { type ComponentProps, type FC, useState } from "react";
import { Input } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = Omit<ComponentProps<typeof Input>, "type">;

const PasswordInput: FC<Properties> = ({ className, ...properties }) => {
  const [isVisible, setIsVisible] = useState(false);

  const handleToggle = (): void => {
    setIsVisible((previous) => !previous);
  };

  const ToggleIcon = isVisible ? EyeOffIcon : EyeIcon;

  return (
    <div className="relative">
      <Input
        {...properties}
        type={isVisible ? "text" : "password"}
        className={cn("pr-9", className)}
      />
      <button
        type="button"
        onClick={handleToggle}
        aria-label={isVisible ? "Hide password" : "Show password"}
        aria-pressed={isVisible}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <ToggleIcon className="size-4" aria-hidden />
      </button>
    </div>
  );
};

export { PasswordInput };
