import { DocumentNodeType } from "../../../../documents/documents";
import { type DocumentContentRepair } from "../../types/types";
import { getDocumentContentRepairs } from "../get-document-content-repairs/get-document-content-repairs.helper";

type JsonObject = Record<string, unknown>;

const isJsonObject = (value: unknown): value is JsonObject => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const childrenOf = (node: JsonObject): unknown[] => {
  const content = node["content"];

  if (Array.isArray(content)) {
    return content;
  }

  const created: unknown[] = [];

  node["content"] = created;

  return created;
};

const resolve = (root: unknown, path: readonly number[]): JsonObject | null => {
  let node: unknown = root;

  for (const index of path) {
    node = isJsonObject(node) ? childrenOf(node)[index] : undefined;
  }

  return isJsonObject(node) ? node : null;
};

const applyRepair = (root: unknown, repair: DocumentContentRepair): void => {
  if (repair.type === "delete") {
    const parent = resolve(root, repair.path.slice(0, -1));
    const index = repair.path.at(-1);

    if (parent !== null && index !== undefined) {
      childrenOf(parent).splice(index, 1);
    }

    return;
  }

  const target = resolve(root, repair.path);

  if (target === null) {
    return;
  }

  if (repair.type === "insert-paragraph") {
    childrenOf(target).unshift({ type: DocumentNodeType.PARAGRAPH });

    return;
  }

  const attrs = target["attrs"];

  if (isJsonObject(attrs)) {
    delete attrs[repair.key];

    if (Object.keys(attrs).length === 0) {
      delete target["attrs"];
    }
  }
};

// The document's JSON with getDocumentContentRepairs applied, on a copy:
// what the Y.Doc reads as once the room has applied the same repairs to it
// (applyDocumentContentRepairs). Still unchecked: the content schema
// decides whether it is valid.
const repairDocumentContent = (content: unknown): unknown => {
  const copy: unknown = structuredClone(content);

  for (const repair of getDocumentContentRepairs(copy)) {
    applyRepair(copy, repair);
  }

  return copy;
};

export { repairDocumentContent };
