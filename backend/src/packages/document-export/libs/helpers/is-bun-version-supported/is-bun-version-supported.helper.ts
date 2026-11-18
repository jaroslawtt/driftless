const VERSION = /^(\d+)\.(\d+)\.(\d+)/;

const parse = (version: string): [number, number, number] | null => {
  // Whatever follows the numbers (`-canary.1`, `+build`) is ignored; the
  // text must start with the three numbers and go on only at `-` or `+`.
  const match = VERSION.exec(version.trim());

  if (match === null) {
    return null;
  }

  const rest = version.trim().slice(match[0].length);

  if (rest !== "" && !rest.startsWith("-") && !rest.startsWith("+")) {
    return null;
  }

  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

// Whether `version` is at least `minimum`, comparing `major.minor.patch` as
// numbers. A version that cannot be read counts as unsupported.
const isBunVersionSupported = (version: string, minimum: string): boolean => {
  const actual = parse(version);
  const required = parse(minimum);

  if (actual === null || required === null) {
    return false;
  }

  for (const [index, value] of actual.entries()) {
    const wanted = required[index] ?? 0;

    if (value !== wanted) {
      return value > wanted;
    }
  }

  return true;
};

export { isBunVersionSupported };
