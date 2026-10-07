import * as Y from "yjs";
import {
  type DocumentContentPayload,
  documentContentValidationSchema,
  getLinkHref,
} from "../../../../documents/documents";
import { COLLABORATION_FRAGMENT_NAME } from "../../constants/constants";
import { type DocumentContentRepair } from "../../types/types";
import { getDocumentContentRepairs } from "../get-document-content-repairs/get-document-content-repairs.helper";
import { repairDocumentContent } from "../repair-document-content/repair-document-content.helper";
import { yXmlFragmentToDocumentContent } from "../y-xml-fragment-to-document-content/y-xml-fragment-to-document-content.helper";

type CheckedDocument = {
  // The content once `repairs` are applied: valid, not yet sanitized.
  content: DocumentContentPayload;
  // Structural repairs a merge of valid edits called for (getDocumentContentRepairs).
  repairs: DocumentContentRepair[];
};

const hasRefusedLink = (value: unknown): boolean => {
  const stack = [value];

  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (typeof node !== "object" || node === null) {
      continue;
    }

    if (
      "type" in node &&
      node.type === "link" &&
      "attrs" in node &&
      typeof node.attrs === "object" &&
      node.attrs !== null
    ) {
      const href = "href" in node.attrs ? node.attrs.href : null;

      if (typeof href !== "string" || getLinkHref(href) === null) {
        return true;
      }
    }

    stack.push(...Object.values(node));
  }

  return false;
};

// What the JSON of the fragment does not show, so the content schema
// cannot refuse it: root types other than the document's fragment, keys
// set on the fragment itself, and attributes set on a Y.XmlText (y-tiptap
// writes marks as formatting, never text attributes). Each would let a
// client store data no check reads.
const hasHiddenData = (doc: Y.Doc): boolean => {
  for (const name of doc.share.keys()) {
    if (name !== COLLABORATION_FRAGMENT_NAME) {
      return true;
    }
  }

  const fragment = doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  for (const item of fragment._map.values()) {
    if (!item.deleted) {
      return true;
    }
  }

  const stack: unknown[] = fragment.toArray();

  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node instanceof Y.XmlText) {
      if (Object.keys(node.getAttributes()).length > 0) {
        return true;
      }
    } else if (node instanceof Y.XmlElement) {
      stack.push(...node.toArray());
    }
  }

  return false;
};

// The check a change must pass before a room takes it (ADR-0010, decision
// 8, «Уточнение 2026-10-06»). Rules no merge of valid edits breaks refuse
// the change: data the JSON does not show, updates waiting for missing
// structs or deletions, unknown nodes, marks and attribute values, refused
// links, the 1 MiB size. Rules a merge does break — child counts, the
// paragraph a list item or callout opens with, a cell's column widths —
// are repaired instead: the result holds the repairs, and their outcome
// must pass the schema too. null: refused.
const checkYjsDocument = (doc: Y.Doc): CheckedDocument | null => {
  if (doc.store.pendingStructs !== null || doc.store.pendingDs !== null) {
    return null;
  }

  if (hasHiddenData(doc)) {
    return null;
  }

  const json = yXmlFragmentToDocumentContent(
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  const repairs = getDocumentContentRepairs(json);
  const result = documentContentValidationSchema.safeParse(
    repairs.length > 0 ? repairDocumentContent(json) : json,
  );

  if (!result.success || hasRefusedLink(result.data)) {
    return null;
  }

  return { content: result.data, repairs };
};

export { checkYjsDocument };
