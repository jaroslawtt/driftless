// The presence palette (ADR-0010, decision 14): the colour of a person's
// caret, selection and avatar in a document's room. Presence carries one of
// these keys, never a colour: the colours are the theme tokens
// --presence-<key> and --presence-<key>-selection in the frontend's
// globals.css.
const PRESENCE_COLORS = [
  "blue",
  "green",
  "purple",
  "red",
  "orange",
  "teal",
  "pink",
  "indigo",
] as const;

type PresenceColor = (typeof PRESENCE_COLORS)[number];

export { PRESENCE_COLORS, type PresenceColor };
