const LAST_C0_CONTROL = 0x1f;
const DELETE = 0x7f;

// True when the text holds a C0 control character (U+0000–U+001F) or DEL
// (U+007F). Postgres refuses U+0000 in text outright, and none of them belongs
// in a name or an address. A loop rather than a regex: ESLint's
// no-control-regex forbids control characters in patterns.
const hasControlCharacter = (value: string): boolean => {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;

    if (code <= LAST_C0_CONTROL || code === DELETE) {
      return true;
    }
  }

  return false;
};

export { hasControlCharacter };
