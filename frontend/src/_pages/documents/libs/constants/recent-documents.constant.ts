import { AvatarTone } from "~/libs/enums/enums";

const RECENT_DOCUMENTS = [
  {
    id: "product-roadmap-q4",
    title: "Product roadmap Q4",
    activity: "Maria K. edited “Scope” · 14 versions today",
    collaborators: [
      { initials: "MK", tone: AvatarTone.LIGHT },
      { initials: "YB", tone: AvatarTone.DARK },
    ],
    editedLabel: "4 min ago",
  },
  {
    id: "reading-list",
    title: "Reading list",
    activity: "You added 3 links",
    collaborators: [{ initials: "YB", tone: AvatarTone.DARK }],
    editedLabel: "Tuesday",
  },
  {
    id: "trip-checklist",
    title: "Trip checklist",
    activity: "Ivan V. restored a version from 12 Sep",
    collaborators: [{ initials: "IV", tone: AvatarTone.MEDIUM }],
    editedLabel: "12 Sep",
  },
  {
    id: "team-handbook",
    title: "Team handbook",
    activity: "Andrii L. left a comment on “Time off”",
    collaborators: [{ initials: "AL", tone: AvatarTone.MEDIUM }],
    editedLabel: "10 Sep",
  },
] as const;

export { RECENT_DOCUMENTS };
