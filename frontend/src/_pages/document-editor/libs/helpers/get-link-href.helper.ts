import { ALLOWED_LINK_PROTOCOLS } from "../constants/constants";

// Starts with a URL scheme ("name:"), as opposed to a bare "example.com".
const SCHEME_PATTERN = /^[a-z][a-z\d+.-]*:/i;

// The href to store for what was typed in the link field, or null when the
// link is not allowed. A bare address gets https://. The scheme is checked on
// the parsed URL, not on the raw text: the URL parser drops tabs and newlines,
// so "java\tscript:" is javascript: to a browser and must be to us too.
const getLinkHref = (input: string): string | null => {
  const trimmed = input.trim();

  if (trimmed === "") {
    return null;
  }

  const candidate = SCHEME_PATTERN.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  if (!URL.canParse(candidate)) {
    return null;
  }

  const url = new URL(candidate);

  return ALLOWED_LINK_PROTOCOLS.has(url.protocol) ? url.href : null;
};

export { getLinkHref };
