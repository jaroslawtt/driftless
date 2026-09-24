// The only schemes a link in a document may use. Anything else — javascript:,
// data:, vbscript:, file: — would run or open something on click.
const ALLOWED_LINK_PROTOCOLS: ReadonlySet<string> = new Set([
  "http:",
  "https:",
  "mailto:",
]);

export { ALLOWED_LINK_PROTOCOLS };
