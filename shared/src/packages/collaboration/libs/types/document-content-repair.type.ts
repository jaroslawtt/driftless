// What an insert repair puts at a container's start: the smallest valid
// child of that container.
type DocumentContentRepairInsert =
  | "listItem"
  | "paragraph"
  | "tableRow"
  | "taskItem";

// One structural repair of a document's tree (ADR-0010, «Уточнение
// 2026-10-06»). `path` holds the child indices from the document down to
// the node (`[]` is the document itself) and `nodeType` the type found
// there, so the repair can be checked against a Y.XmlFragment before it is
// applied. Repairs only add (a child at a container's start) or drop one
// attribute; they never delete what a client wrote, so a change still in
// flight from a third client lands in a structure that is still there.
// They come in an order in which each path is still valid after the ones
// before it.
type DocumentContentRepair =
  | {
      insert: DocumentContentRepairInsert;
      nodeType: string;
      path: number[];
      type: "insert";
    }
  | { key: string; nodeType: string; path: number[]; type: "remove-attribute" };

export { type DocumentContentRepair, type DocumentContentRepairInsert };
