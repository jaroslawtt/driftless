import { type JSONContent } from "@tiptap/react";
import { WEEKLY_PLAN_CONTENT } from "./weekly-plan-content.constant";

const title = (text: string): JSONContent => ({
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text }],
});

const section = (text: string): JSONContent => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});

const EMPTY_PARAGRAPH = { type: "paragraph" } satisfies JSONContent;

const EMPTY_BULLETED_LIST = {
  type: "bulletList",
  content: [{ type: "listItem", content: [EMPTY_PARAGRAPH] }],
} satisfies JSONContent;

const EMPTY_CHECKLIST = {
  type: "taskList",
  content: [
    { type: "taskItem", attrs: { checked: false }, content: [EMPTY_PARAGRAPH] },
  ],
} satisfies JSONContent;

// Section scaffolds: each section's heading with an empty block to write in.
const MEETING_NOTES_CONTENT = {
  type: "doc",
  content: [
    title("Meeting notes"),
    section("Agenda"),
    EMPTY_BULLETED_LIST,
    section("Notes"),
    EMPTY_PARAGRAPH,
    section("Next steps"),
    EMPTY_CHECKLIST,
  ],
} satisfies JSONContent;

const SPEC_CONTENT = {
  type: "doc",
  content: [
    title("Spec"),
    section("Problem"),
    EMPTY_PARAGRAPH,
    section("Scope"),
    EMPTY_BULLETED_LIST,
    section("Open questions"),
    EMPTY_BULLETED_LIST,
  ],
} satisfies JSONContent;

// What a new document can start from. Each is a whole Tiptap document whose
// title is the template's name: templates are offered only while the new
// document is blank, so the title they fill in is always empty. The editor
// loads them as JSON through its own schema, never as HTML, so a link in a
// template goes through the same checks as a typed or pasted one.
const DOCUMENT_TEMPLATES = [
  {
    id: "meeting-notes",
    name: "Meeting notes",
    description: "Agenda · notes",
    icon: "lines",
    content: MEETING_NOTES_CONTENT,
  },
  {
    id: "weekly-plan",
    name: "Weekly plan",
    description: "Priorities · tasks",
    icon: "checklist",
    content: WEEKLY_PLAN_CONTENT,
  },
  {
    id: "spec",
    name: "Spec",
    description: "Problem · scope",
    icon: "file",
    content: SPEC_CONTENT,
  },
] as const;

export { DOCUMENT_TEMPLATES };
