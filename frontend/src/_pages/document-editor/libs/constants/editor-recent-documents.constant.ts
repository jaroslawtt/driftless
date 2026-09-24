// The rest of the editor sidebar's "Recent" list, newest first: static
// entries with no page, shown as unavailable, until the list comes from the
// backend. The open document is drawn above them from its own data.
const EDITOR_RECENT_DOCUMENTS = [
  {
    id: "interview-questions",
    title: "Interview questions",
    editedLabel: "Yesterday",
  },
  { id: "reading-list", title: "Reading list", editedLabel: "Tuesday" },
  { id: "trip-checklist", title: "Trip checklist", editedLabel: "12 Sep" },
] as const;

export { EDITOR_RECENT_DOCUMENTS };
