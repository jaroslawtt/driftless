// The Publish to web popover's lines (ADR-0029, decisions 2 and 3): the
// description under its switch, off and on, and the line over "Update
// published version" once the document has moved on.
const PUBLISH_TO_WEB_TEXT = {
  off: "Off. Anyone with the link can read a published copy, without signing in.",
  on: "Anyone with the link can read the published copy.",
  outdated: "The document has changed since it was published",
} as const;

export { PUBLISH_TO_WEB_TEXT };
