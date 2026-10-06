import { DocumentNodeType } from "../../../../documents/documents";
import { type DocumentContentRepairInsert } from "../../types/types";

// A node an insert repair adds, as the JSON a Y.XmlFragment reads back as
// (attributes that are null are not stored there, so none is written).
type RepairNode = {
  attrs?: Record<string, boolean | number>;
  content?: RepairNode[];
  type: string;
};

const paragraph = (): RepairNode => {
  return { type: DocumentNodeType.PARAGRAPH };
};

// The smallest valid child of each container an insert repair fills: an
// empty paragraph, an item holding one, an unchecked task, a row of one
// plain cell.
const getDocumentContentRepairNode = (
  insert: DocumentContentRepairInsert,
): RepairNode => {
  switch (insert) {
    case "paragraph": {
      return paragraph();
    }

    case "listItem": {
      return { type: DocumentNodeType.LIST_ITEM, content: [paragraph()] };
    }

    case "taskItem": {
      return {
        type: DocumentNodeType.TASK_ITEM,
        attrs: { checked: false },
        content: [paragraph()],
      };
    }

    case "tableRow": {
      return {
        type: DocumentNodeType.TABLE_ROW,
        content: [
          {
            type: DocumentNodeType.TABLE_CELL,
            attrs: { colspan: 1, rowspan: 1 },
            content: [paragraph()],
          },
        ],
      };
    }

    default: {
      const exhaustive: never = insert;

      return exhaustive;
    }
  }
};

export { getDocumentContentRepairNode, type RepairNode };
