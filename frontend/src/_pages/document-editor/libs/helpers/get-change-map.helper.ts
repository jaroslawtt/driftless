import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { StepMap } from "@tiptap/pm/transform";

// A change that came from the Y.Doc replaces the whole document in one step,
// which maps nothing. The one region that differs is found by comparing the
// two documents (unchanged nodes are shared, so the walk is short).
const getChangeMap = (
  before: ProseMirrorNode,
  after: ProseMirrorNode,
): StepMap | null => {
  const start = before.content.findDiffStart(after.content);

  if (start === null) {
    return null;
  }

  const end = before.content.findDiffEnd(after.content);

  if (end === null) {
    return null;
  }

  let { a: endBefore, b: endAfter } = end;

  if (endBefore < start || endAfter < start) {
    const shift = start - Math.min(endBefore, endAfter);

    endBefore += shift;
    endAfter += shift;
  }

  return new StepMap([start, endBefore - start, endAfter - start]);
};

export { getChangeMap };
