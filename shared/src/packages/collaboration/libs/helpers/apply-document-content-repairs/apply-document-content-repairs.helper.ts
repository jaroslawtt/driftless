import * as Y from "yjs";
import { DocumentNodeType } from "../../../../documents/documents";
import { type DocumentContentRepair } from "../../types/types";

// The node at `path` when it is a Y.XmlElement of `nodeType` (the fragment
// itself for the document), else null.
const resolve = (
  fragment: Y.XmlFragment,
  path: readonly number[],
  nodeType: string,
): null | Y.XmlElement | Y.XmlFragment => {
  let node: Y.XmlElement | Y.XmlFragment = fragment;

  for (const index of path) {
    const child: unknown = node.get(index);

    if (!(child instanceof Y.XmlElement)) {
      return null;
    }

    node = child;
  }

  const actualType =
    node instanceof Y.XmlElement ? node.nodeName : DocumentNodeType.DOC;

  return actualType === nodeType ? node : null;
};

// Applies repairs from getDocumentContentRepairs to the Y.XmlFragment the
// JSON was read from, as the smallest Y changes: a deletion of the empty
// container, an empty paragraph inserted, one attribute removed. Returns
// false, having applied none, when a path does not lead to the node the
// repair names (a JSON index that does not match the fragment's); the
// caller then refuses the change. Call it inside one transaction.
const applyDocumentContentRepairs = (
  fragment: Y.XmlFragment,
  repairs: readonly DocumentContentRepair[],
): boolean => {
  // Every path holds in the tree before any repair as well as after the
  // ones before it (see getDocumentContentRepairs), so all are checked
  // first and nothing is applied when one fails.
  const isResolved = repairs.every(
    (repair) => resolve(fragment, repair.path, repair.nodeType) !== null,
  );

  if (!isResolved) {
    return false;
  }

  for (const repair of repairs) {
    const target = resolve(fragment, repair.path, repair.nodeType);

    if (target === null) {
      return false;
    }

    switch (repair.type) {
      case "delete": {
        const parent = target.parent;
        const index = repair.path.at(-1);

        if (
          !(
            parent instanceof Y.XmlElement || parent instanceof Y.XmlFragment
          ) ||
          index === undefined
        ) {
          return false;
        }

        parent.delete(index, 1);
        break;
      }

      case "insert-paragraph": {
        target.insert(0, [new Y.XmlElement(DocumentNodeType.PARAGRAPH)]);
        break;
      }

      case "remove-attribute": {
        if (target instanceof Y.XmlElement) {
          target.removeAttribute(repair.key);
        }

        break;
      }

      default: {
        const exhaustive: never = repair;

        return exhaustive;
      }
    }
  }

  return true;
};

export { applyDocumentContentRepairs };
