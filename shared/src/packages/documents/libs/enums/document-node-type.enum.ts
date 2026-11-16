// Every node type documentContent accepts: the nodes getDocumentExtensions
// enables in the editor, ProseMirror's own "doc" and "text" included. The
// schema builds its node literals from this object, and the frontend test
// that creates a real editor compares its schema's nodes with these values,
// so an editor extension added without a schema change fails there instead
// of as a 422 on save (ADR-0007, decision 4).
const DocumentNodeType = {
  DOC: "doc",
  TEXT: "text",
  HARD_BREAK: "hardBreak",
  PARAGRAPH: "paragraph",
  HEADING: "heading",
  BLOCKQUOTE: "blockquote",
  BULLET_LIST: "bulletList",
  ORDERED_LIST: "orderedList",
  LIST_ITEM: "listItem",
  TASK_LIST: "taskList",
  TASK_ITEM: "taskItem",
  HORIZONTAL_RULE: "horizontalRule",
  CALLOUT: "callout",
  CODE_BLOCK: "codeBlock",
  TABLE: "table",
  TABLE_ROW: "tableRow",
  TABLE_HEADER: "tableHeader",
  TABLE_CELL: "tableCell",
  IMAGE: "image",
  FILE: "file",
} as const;

export { DocumentNodeType };
