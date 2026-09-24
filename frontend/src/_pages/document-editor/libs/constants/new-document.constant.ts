import { type JSONContent } from "@tiptap/react";
import { BLOCK_PLACEHOLDERS } from "./block-placeholders.constant";

// The document "New document" opens: an empty title and an empty paragraph,
// with the labels the design gives a draft. There is no real id yet (nothing
// is saved), so the draft lives at its own route rather than under an id.
const NEW_DOCUMENT = {
  // What the draft is called until its title has text.
  title: BLOCK_PLACEHOLDERS.title,
  savedLabel: "Saved",
  createdLabel: "Created just now · version 1",
  recentLabel: "Just now · draft",
  content: {
    type: "doc",
    content: [{ type: "heading", attrs: { level: 1 } }, { type: "paragraph" }],
  } satisfies JSONContent,
} as const;

export { NEW_DOCUMENT };
