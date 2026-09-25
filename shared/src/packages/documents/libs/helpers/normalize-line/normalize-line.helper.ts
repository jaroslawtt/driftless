// Control characters and every run of whitespace become one space: a title
// or an excerpt is one line of text in a list.
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_OR_WHITESPACE = /[\s\u0000-\u001F\u007F]+/g;

// Invisible format characters (zero-width space, BOM, direction marks) are
// removed: a line made only of them would look empty. The zero-width
// non-joiner and joiner (U+200C, U+200D) stay: emoji sequences such as a
// family and scripts such as Persian need them.
const FORMAT_CHARACTERS = /(?![‌‍])\p{Cf}/gu;

// A joiner at either end of the line joins nothing; left there, a line made
// only of joiners would look empty yet not be "".
const EDGE_JOINERS_OR_SPACES = /^[\s‌‍]+|[\s‌‍]+$/g;

const normalizeLine = (value: string): string => {
  return value
    .replace(FORMAT_CHARACTERS, "")
    .replace(CONTROL_OR_WHITESPACE, " ")
    .replace(EDGE_JOINERS_OR_SPACES, "");
};

export { normalizeLine };
