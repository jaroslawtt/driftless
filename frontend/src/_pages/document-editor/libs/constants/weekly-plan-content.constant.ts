import { type JSONContent } from "@tiptap/react";

const paragraph = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const heading = (level: 1 | 2, text: string): JSONContent => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});

const taskItem = (text: string, checked: boolean): JSONContent => ({
  type: "taskItem",
  attrs: { checked },
  content: [paragraph(text)],
});

const listItem = (text: string): JSONContent => ({
  type: "listItem",
  content: [paragraph(text)],
});

// Weekly plan as a Tiptap document: the same blocks the static page of ticket
// documents/03 drew, in the JSON the editor loads and a backend will one day
// store. Nothing is saved: a reload starts from this again.
const WEEKLY_PLAN_CONTENT = {
  type: "doc",
  content: [
    heading(1, "Weekly plan"),
    paragraph(
      "Three things matter this week, everything else can wait. Keep the list short enough that it still fits on one screen on Friday.",
    ),
    heading(2, "Priorities"),
    {
      type: "taskList",
      content: [
        taskItem("Send the revised estimate", true),
        taskItem("Draft the onboarding email sequence", false),
        taskItem("Review the pricing page copy with Maria", false),
      ],
    },
    {
      type: "blockquote",
      content: [
        paragraph(
          "If a task has been carried over twice, it either gets scheduled or dropped.",
        ),
      ],
    },
    heading(2, "Notes"),
    {
      type: "bulletList",
      content: [
        listItem("Thursday standup moves to 11:00"),
        listItem("Ask about the new invoicing flow before the demo"),
      ],
    },
  ],
} satisfies JSONContent;

export { WEEKLY_PLAN_CONTENT };
