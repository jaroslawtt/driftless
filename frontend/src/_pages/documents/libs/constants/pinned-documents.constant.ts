import { PinnedStatus } from "../enums/enums";
import { AvatarTone } from "~/libs/enums/enums";

const PINNED_DOCUMENTS = [
  {
    id: "weekly-plan",
    title: "Weekly plan",
    excerpt:
      "Three things matter this week, everything else can wait. Keep the list short enough that it still fits on one screen on Friday…",
    status: { kind: PinnedStatus.EDITING, label: "2 editing" },
    collaborators: [
      { initials: "YB", tone: AvatarTone.DARK },
      { initials: "MK", tone: AvatarTone.LIGHT },
    ],
    editedLabel: "2 min ago",
  },
  {
    id: "onboarding-email-copy",
    title: "Onboarding email copy",
    excerpt:
      "Day 1 welcome, day 3 first document, day 7 invite a teammate. Keep every message under 120 words…",
    status: null,
    collaborators: [{ initials: "MK", tone: AvatarTone.LIGHT }],
    editedLabel: "Maria K. · 1 h ago",
  },
  {
    id: "interview-questions",
    title: "Interview questions",
    excerpt:
      "Start with how they decide what not to build. Then walk through one project end to end, no slides…",
    status: { kind: PinnedStatus.SHARED, label: "Shared" },
    collaborators: [
      { initials: "AL", tone: AvatarTone.MEDIUM },
      { initials: "IV", tone: AvatarTone.LIGHT },
    ],
    editedLabel: "Yesterday",
  },
] as const;

export { PINNED_DOCUMENTS };
