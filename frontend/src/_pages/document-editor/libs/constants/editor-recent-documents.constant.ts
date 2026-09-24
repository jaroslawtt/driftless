// The editor sidebar's "Recent" list, newest first. Only the open document
// is a link; the others have no page yet.
const EDITOR_RECENT_DOCUMENTS = [
  { id: "weekly-plan", title: "Weekly plan", editedLabel: "2 min ago" },
  {
    id: "interview-questions",
    title: "Interview questions",
    editedLabel: "Yesterday",
  },
  { id: "reading-list", title: "Reading list", editedLabel: "Tuesday" },
  { id: "trip-checklist", title: "Trip checklist", editedLabel: "12 Sep" },
] as const;

export { EDITOR_RECENT_DOCUMENTS };
