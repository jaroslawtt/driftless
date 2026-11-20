import { DocumentNodeType } from "@shared/index";
import { type Extensions, Extension, Mark } from "@tiptap/react";

// The version preview's markup of a comparison (ADR-0027, decision 6). These
// extensions are added only to the preview's list, never to
// getDocumentExtensions: a change mark is no node or mark of the document,
// so the editor, the content schema, the backend, history, search and the
// export never see it.

type DiffMarkKind = "delete" | "insert";

const DIFF_MARK_TAGS = {
  insert: "ins",
  delete: "del",
} as const satisfies Record<DiffMarkKind, string>;

type MarkAttributes = Record<string, unknown>;

const getChange = (attributes: MarkAttributes): number | null => {
  const change = attributes["change"];

  return typeof change === "number" ? change : null;
};

// One mark per kind. `change` is the number of the change the piece belongs
// to (the navigation finds it by `data-change`); `first` is true on the first
// piece of a run, which alone carries the visible sign and the hidden word
// ("+" and "Inserted: "). renderHTML has only the element: the static
// renderer takes no sibling next to a mark's content, so the sign is added
// by the preview's mark mapping (StaticDocumentContent, DiffPiece).
const createDiffMark = (name: string, kind: DiffMarkKind): Mark => {
  return Mark.create({
    name,
    inclusive: false,
    addAttributes() {
      return {
        change: { default: null, rendered: false },
        first: { default: false, rendered: false },
      };
    },
    parseHTML() {
      return [];
    },
    renderHTML({ mark }) {
      const change = getChange(mark.attrs);

      return [
        DIFF_MARK_TAGS[kind],
        {
          "data-diff": kind,
          ...(change === null ? {} : { "data-change": String(change) }),
        },
        0,
      ];
    },
  });
};

const DiffInsert = createDiffMark("diffInsert", "insert");
const DiffDelete = createDiffMark("diffDelete", "delete");

const DIFF_BLOCK_TYPES = [
  DocumentNodeType.PARAGRAPH,
  DocumentNodeType.HEADING,
  DocumentNodeType.BLOCKQUOTE,
  DocumentNodeType.CALLOUT,
  DocumentNodeType.BULLET_LIST,
  DocumentNodeType.ORDERED_LIST,
  DocumentNodeType.LIST_ITEM,
  DocumentNodeType.TASK_LIST,
  DocumentNodeType.TASK_ITEM,
  DocumentNodeType.HORIZONTAL_RULE,
  DocumentNodeType.CODE_BLOCK,
  DocumentNodeType.TABLE,
  DocumentNodeType.TABLE_ROW,
  DocumentNodeType.TABLE_HEADER,
  DocumentNodeType.TABLE_CELL,
  DocumentNodeType.IMAGE,
  DocumentNodeType.FILE,
];

// `data-diff` on a block: "insert" and "delete" for a block that is wholly
// new or gone, "modify" for one whose formatting changed
// (`data-diff-formatting`); `data-change` numbers the change of such a block.
const DiffBlockAttributes = Extension.create({
  name: "diffBlockAttributes",
  addGlobalAttributes() {
    return [
      {
        types: DIFF_BLOCK_TYPES,
        attributes: {
          diff: {
            default: null,
            parseHTML: () => null,
            renderHTML: (attributes: MarkAttributes) => {
              const diff = attributes["diff"];

              return typeof diff === "string" ? { "data-diff": diff } : {};
            },
          },
          diffFormatting: {
            default: false,
            parseHTML: () => false,
            renderHTML: (attributes: MarkAttributes) => {
              return attributes["diffFormatting"] === true
                ? { "data-diff-formatting": "" }
                : {};
            },
          },
          diffChange: {
            default: null,
            parseHTML: () => null,
            renderHTML: (attributes: MarkAttributes) => {
              const change = attributes["diffChange"];

              return typeof change === "number"
                ? { "data-change": String(change) }
                : {};
            },
          },
        },
      },
    ];
  },
});

const DIFF_EXTENSIONS = [
  DiffInsert,
  DiffDelete,
  DiffBlockAttributes,
] satisfies Extensions;

export {
  DIFF_EXTENSIONS,
  type DiffMarkKind,
  DiffBlockAttributes,
  DiffDelete,
  DiffInsert,
};
