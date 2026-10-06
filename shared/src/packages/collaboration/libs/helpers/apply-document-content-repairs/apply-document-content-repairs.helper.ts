import * as Y from "yjs";
import { DocumentNodeType } from "../../../../documents/documents";
import { type DocumentContentRepair } from "../../types/types";
import {
  getDocumentContentRepairNode,
  type RepairNode,
} from "../get-document-content-repair-node/get-document-content-repair-node.helper";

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

// A repair node as y-tiptap would write it: an element per node, its
// attributes set (numbers and booleans are all a repair node holds).
const toYElement = ({
  attrs = {},
  content = [],
  type,
}: RepairNode): Y.XmlElement => {
  const element = new Y.XmlElement(type);

  // Y.XmlElement types its attributes as strings unless told otherwise;
  // Yjs stores any value it can encode, as y-tiptap writes numbers and
  // booleans (see documentContentToYXmlFragment).
  for (const [key, value] of Object.entries(attrs)) {
    (
      element as Y.XmlElement<Record<string, NonNullable<unknown>>>
    ).setAttribute(key, value);
  }

  element.insert(0, content.map(toYElement));

  return element;
};

// Applies repairs from getDocumentContentRepairs to the Y.XmlFragment the
// JSON was read from, as the smallest Y changes: a child inserted at a
// container's start, one attribute removed. Returns false, having applied
// none, when a path does not lead to the node the repair names (a JSON
// index that does not match the fragment's); the caller then refuses the
// change. Call it inside one transaction.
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

    if (repair.type === "insert") {
      target.insert(0, [
        toYElement(getDocumentContentRepairNode(repair.insert)),
      ]);
    } else if (target instanceof Y.XmlElement) {
      target.removeAttribute(repair.key);
    }
  }

  return true;
};

export { applyDocumentContentRepairs };
