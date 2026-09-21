import { UserValidationRule } from "@shared/index";
import { type FC } from "react";
import { cn } from "~/libs/helpers/helpers";

const SEGMENT_COUNT = 4;
const STRONG_PASSWORD_LENGTH = 12;

type Properties = {
  value: string;
};

const getScore = (value: string): number => {
  if (!value) {
    return 0;
  }

  const rules = [
    value.length >= UserValidationRule.PASSWORD_MIN_LENGTH,
    UserValidationRule.PASSWORD_NUMBER_REGEX.test(value),
    /[a-z]/.test(value) && /[A-Z]/.test(value),
    value.length >= STRONG_PASSWORD_LENGTH,
  ];

  return rules.filter(Boolean).length;
};

const PasswordStrength: FC<Properties> = ({ value }) => {
  const score = getScore(value);

  return (
    <div aria-hidden className="flex gap-1 pt-px">
      {Array.from({ length: SEGMENT_COUNT }, (_segment, index) => (
        <span
          key={index}
          className={cn(
            "h-[3px] flex-1 rounded-sm transition-colors",
            index < score ? "bg-primary" : "bg-border",
          )}
        />
      ))}
    </div>
  );
};

export { PasswordStrength };
