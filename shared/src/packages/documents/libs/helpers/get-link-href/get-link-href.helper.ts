import { ALLOWED_LINK_PROTOCOLS } from "../../constants/constants";

// Starts with a URL scheme ("name:"), as opposed to a bare "example.com".
const SCHEME_PATTERN = /^[a-z][a-z\d+.-]*:/i;

// Control characters: a browser's URL parser drops tabs and newlines anywhere
// in an address, so "java\tscript:" is javascript: once clicked.
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/g;

const WHITESPACE = /\s/g;

// The href to store for a link, or null when the link is not allowed: only
// http:, https: and mailto:. A bare address gets https://.
//
// Control characters are removed before anything else, and the scheme is
// looked for with spaces removed too. Otherwise "java\tscript:80/x" has no
// scheme by the pattern, gets https:// glued on, and parses as the harmless
// https://javascript:80/x — while the browser, which strips the tab, runs it
// as javascript:. The returned href is the parsed URL, so what is stored is
// what the browser will open.
const getLinkHref = (input: string): string | null => {
  const cleaned = input.replace(CONTROL_CHARACTERS, "").trim();

  if (cleaned === "") {
    return null;
  }

  const candidate = SCHEME_PATTERN.test(cleaned.replace(WHITESPACE, ""))
    ? cleaned
    : `https://${cleaned}`;

  if (!URL.canParse(candidate)) {
    return null;
  }

  const url = new URL(candidate);

  return ALLOWED_LINK_PROTOCOLS.has(url.protocol) ? url.href : null;
};

export { getLinkHref };
