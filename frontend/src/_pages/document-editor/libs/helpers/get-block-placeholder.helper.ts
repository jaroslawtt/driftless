import { type Node } from "@tiptap/pm/model";
import { BLOCK_PLACEHOLDERS } from "../constants/constants";

// The hint an empty block carries: "Untitled" on a level-1 heading, "Start
// writing" on a paragraph, nothing elsewhere. The editor's Placeholder
// extension and the static HTML drawn before mount both ask here, so the
// page shows the same hints before and after the editor takes over. Which
// hinted blocks actually show their hint is up to globals.css: the title and
// the paragraph right under it.
const getBlockPlaceholder = (
  node: Pick<Node, "attrs" | "childCount" | "type">,
): string => {
  if (node.childCount > 0) {
    return "";
  }

  if (node.type.name === "heading") {
    return node.attrs["level"] === 1 ? BLOCK_PLACEHOLDERS.title : "";
  }

  return node.type.name === "paragraph" ? BLOCK_PLACEHOLDERS.text : "";
};

export { getBlockPlaceholder };
