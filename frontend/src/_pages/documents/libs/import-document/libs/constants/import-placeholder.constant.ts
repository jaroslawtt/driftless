// A placeholder paragraph carries one of these around its entry's index
// from the DOM pass to the assembled JSON, where it becomes the final text
// ("Image not imported: <name>") and its place in the tree is recorded.
// Private-use characters: ordinary text never holds them in this shape.
const PLACEHOLDER_START = "";
const PLACEHOLDER_END = "";
const PLACEHOLDER_PATTERN = /^(\d+)$/;

export { PLACEHOLDER_END, PLACEHOLDER_PATTERN, PLACEHOLDER_START };
