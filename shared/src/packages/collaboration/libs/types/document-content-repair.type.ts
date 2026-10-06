// One structural repair of a document's tree (ADR-0010, «Уточнение
// 2026-10-06»). `path` holds the child indices from the document down to
// the node (`[]` is the document itself) and `nodeType` the type found
// there, so the repair can be checked against a Y.XmlFragment before it is
// applied. Repairs come in an order in which each path is still valid
// after the ones before it have been applied.
type DocumentContentRepair =
  | { key: string; nodeType: string; path: number[]; type: "remove-attribute" }
  | { nodeType: string; path: number[]; type: "delete" }
  | { nodeType: string; path: number[]; type: "insert-paragraph" };

export { type DocumentContentRepair };
