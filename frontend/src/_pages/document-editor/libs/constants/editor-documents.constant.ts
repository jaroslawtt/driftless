import { WEEKLY_PLAN_CONTENT } from "./weekly-plan-content.constant";
import { AvatarTone } from "~/libs/enums/enums";

// The documents the editor can open, until documents come from the backend.
// Only Weekly plan has content in the design, so it is the only one; any
// other id is a 404. The body is a Tiptap document the editor loads; the
// labels around it are static text: nothing is saved.
const EDITOR_DOCUMENTS = [
  {
    id: "weekly-plan",
    title: "Weekly plan",
    editedLabel: "Edited 2 minutes ago",
    savedLabel: "Saved",
    createdLabel: "Created 14 Sep",
    collaborators: [
      { name: "Yaroslav B.", initials: "YB", tone: AvatarTone.DARK },
      { name: "Maria K.", initials: "MK", tone: AvatarTone.LIGHT },
    ],
    content: WEEKLY_PLAN_CONTENT,
  },
] as const;

export { EDITOR_DOCUMENTS };
