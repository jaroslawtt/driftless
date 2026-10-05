import { type Transaction } from "@tiptap/pm/state";
import { AttrStep } from "@tiptap/pm/transform";
import { combineTransactionSteps } from "@tiptap/react";

// Where the transactions changed the document, in the new document's
// positions: the range each step replaced, carried through the steps after
// it. An attribute step (setNodeAttribute) replaces nothing, so its node's
// position is taken instead. The plugins that keep node attributes in the
// documents API's range (DocumentCodeBlock, DocumentTable) walk only these
// ranges, so typing in a long document does not walk all of it.
const getChangedRanges = (
  oldDocument: Parameters<typeof combineTransactionSteps>[0],
  transactions: readonly Transaction[],
): { from: number; to: number }[] => {
  const transform = combineTransactionSteps(oldDocument, [...transactions]);
  const ranges: { from: number; to: number }[] = [];

  transform.steps.forEach((step, index) => {
    const after = transform.mapping.slice(index + 1);
    const add = (from: number, to: number): void => {
      ranges.push({ from: after.map(from, -1), to: after.map(to, 1) });
    };

    step.getMap().forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      add(newStart, newEnd);
    });

    if (step instanceof AttrStep) {
      add(step.pos, step.pos + 1);
    }
  });

  return ranges;
};

export { getChangedRanges };
