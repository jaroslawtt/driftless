import { type DOMOutputSpec } from "@tiptap/pm/model";

const DIFF_ATTRIBUTE_NAMES = [
  "data-diff",
  "data-diff-formatting",
  "data-change",
] as const;

// The comparison's attributes of the version preview (`data-diff`, ...,
// put on a block by DiffBlockAttributes) added to the root element of a
// node's own markup, for a node whose renderHTML does not spread its
// HTMLAttributes. In the editor there are none and the spec is returned as
// it is.
const mergeDiffAttributes = (
  spec: DOMOutputSpec,
  attributes: Record<string, unknown>,
): DOMOutputSpec => {
  const [tag, own, ...rest] = spec as [
    string,
    Record<string, string>,
    ...DOMOutputSpec[],
  ];
  const diff: Record<string, string> = {};

  for (const name of DIFF_ATTRIBUTE_NAMES) {
    const value = attributes[name];

    if (typeof value === "string") {
      diff[name] = value;
    }
  }

  return Object.keys(diff).length === 0
    ? spec
    : [tag, { ...own, ...diff }, ...rest];
};

export { mergeDiffAttributes };
