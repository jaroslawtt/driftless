// Control characters and every run of whitespace become one space: a title
// or an excerpt is one line of text in a list.
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_OR_WHITESPACE = /[\s\u0000-\u001F\u007F]+/g;

// Invisible format characters (zero-width space and joiners, BOM, direction
// marks) are removed: a line made only of them would look empty.
const FORMAT_CHARACTERS = /\p{Cf}/gu;

const normalizeLine = (value: string): string => {
  return value
    .replace(FORMAT_CHARACTERS, "")
    .replace(CONTROL_OR_WHITESPACE, " ")
    .trim();
};

export { normalizeLine };
