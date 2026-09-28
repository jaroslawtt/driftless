// Control characters: a browser's URL parser drops tabs and newlines anywhere
// in an address, so "/\t/evil.com" opens as "//evil.com".
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_CHARACTER = /[\u0000-\u001F\u007F]/;

/**
 * The one check for a return path (`next`) the app is asked to go to after
 * sign-in (ADR-0008, decision 2). It comes from a URL anyone can craft, so it
 * is accepted only as a path on this origin: a string that starts with "/"
 * but not with "//" or "/\" (browsers read both as the address of another
 * host) and holds no control characters. Anything else — an absolute URL,
 * "javascript:", an array from a repeated parameter — is null, and the caller
 * goes to its default instead. Without it, a link to our /sign-in would be an
 * open redirect to any site.
 *
 * With the first two characters fixed like that, the URL parser reads the
 * value as a path-absolute URL: nothing after them can change the host.
 */
const getSafeNextPath = (value: unknown): null | string => {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\") ||
    CONTROL_CHARACTER.test(value)
  ) {
    return null;
  }

  return value;
};

export { getSafeNextPath };
