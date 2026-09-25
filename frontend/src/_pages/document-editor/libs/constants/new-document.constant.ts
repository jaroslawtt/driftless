import { type JSONContent } from "@tiptap/react";
import { BLOCK_PLACEHOLDERS } from "./block-placeholders.constant";

// The document "New document" opens: an empty title and an empty paragraph,
// with the labels the design gives a draft. It has no id until its first
// edit creates it (ADR-0007, decision 5), so the draft lives at its own
// route rather than under an id.
const NEW_DOCUMENT = {
  // What the draft is called until its title has text.
  title: BLOCK_PLACEHOLDERS.title,
  // The status bar's label before the first edit creates the document,
  // and after it, in front of the version.
  unsavedLabel: "Not saved yet",
  createdLabel: "Created just now",
  recentLabel: "Just now · draft",
  // The sidebar's label once the first edit has created the document.
  createdRecentLabel: "Just now",
  content: {
    type: "doc",
    content: [{ type: "heading", attrs: { level: 1 } }, { type: "paragraph" }],
  } satisfies JSONContent,
} as const;

export { NEW_DOCUMENT };
