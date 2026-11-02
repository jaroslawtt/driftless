// The groups of the card view when the list is ordered by the edit date
// (ADR-0015, decision 1), newest first: UTC calendar days from the edit to
// the day the page is drawn — 0 and less Today, 1 to 6 Previous 7 days (the
// seven days of the filter "Edited · Last 7 days", today included), 7 and
// more Earlier. The days are the ones the tile's time reads in
// (getRelativeTimeLabel: "yesterday" … "6 days ago", from the seventh day
// a date).
const DOCUMENT_EDITED_GROUPS = ["today", "previous", "earlier"] as const;

type DocumentEditedGroup = (typeof DOCUMENT_EDITED_GROUPS)[number];

// The heading of a group, without a count: the list holds only the first
// documents, and "Earlier · 5" would be wrong.
const DOCUMENT_EDITED_GROUP_LABELS = {
  today: "Today",
  previous: "Previous 7 days",
  earlier: "Earlier",
} as const satisfies Record<DocumentEditedGroup, string>;

export {
  DOCUMENT_EDITED_GROUP_LABELS,
  DOCUMENT_EDITED_GROUPS,
  type DocumentEditedGroup,
};
