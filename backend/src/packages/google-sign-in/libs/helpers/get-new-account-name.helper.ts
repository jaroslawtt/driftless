import { hasControlCharacter, UserValidationRule } from "@shared/index";

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

const clean = (value: string): string => {
  return Array.from(value)
    .filter((character) => !hasControlCharacter(character))
    .join("")
    .trim();
};

// The full name of an account a Google sign-in creates (ADR-0026 and the
// ticket): the token's `name`, else the address up to the `@`; control
// characters removed, cut to 100 graphemes, and one shorter than the sign-up
// minimum is padded with the address.
const getNewAccountName = ({
  email,
  name,
}: {
  email: string;
  name: null | string;
}): string => {
  const [localPart = email] = email.split("@");
  const candidate = clean(name ?? "") || clean(localPart) || clean(email);
  let result = candidate;

  if (
    Array.from(segmenter.segment(result)).length <
    UserValidationRule.FULL_NAME_MIN_LENGTH
  ) {
    result = `${result} ${clean(email)}`.trim();
  }

  return Array.from(segmenter.segment(result))
    .slice(0, UserValidationRule.FULL_NAME_MAX_LENGTH)
    .map((part) => part.segment)
    .join("")
    .trim();
};

export { getNewAccountName };
