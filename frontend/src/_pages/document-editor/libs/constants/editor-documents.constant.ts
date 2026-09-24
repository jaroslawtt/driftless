import { AvatarTone } from "~/libs/enums/enums";

// The documents the editor can open, until documents come from the backend.
// Only Weekly plan has content in the design, so it is the only one; any
// other id is a 404. Every label is static text: nothing is counted or saved.
const EDITOR_DOCUMENTS = [
  {
    id: "weekly-plan",
    title: "Weekly plan",
    editedLabel: "Edited 2 minutes ago",
    savedLabel: "Saved",
    createdLabel: "Created 14 Sep",
    wordCount: 182,
    collaborators: [
      { name: "Yaroslav B.", initials: "YB", tone: AvatarTone.DARK },
      { name: "Maria K.", initials: "MK", tone: AvatarTone.LIGHT },
    ],
    intro:
      "Three things matter this week, everything else can wait. Keep the list short enough that it still fits on one screen on Friday.",
    priorities: [
      { text: "Send the revised estimate", isDone: true },
      { text: "Draft the onboarding email sequence", isDone: false },
      { text: "Review the pricing page copy with Maria", isDone: false },
    ],
    quote:
      "If a task has been carried over twice, it either gets scheduled or dropped.",
    notes: [
      "Thursday standup moves to 11:00",
      "Ask about the new invoicing flow before the demo",
    ],
  },
] as const;

export { EDITOR_DOCUMENTS };
