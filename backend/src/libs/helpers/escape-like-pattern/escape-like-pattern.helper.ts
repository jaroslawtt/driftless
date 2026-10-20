// The user's text as a literal inside a LIKE / ILIKE pattern (ADR-0012,
// decision 2): `\`, `%` and `_` each get a backslash, LIKE's default escape
// character in PostgreSQL, so `100%` matches "100%" and not "100 items".
// The caller wraps the result in `%…%` and passes it as a parameter.
const escapeLikePattern = (text: string): string => {
  return text.replaceAll(/[\\%_]/g, "\\$&");
};

export { escapeLikePattern };
