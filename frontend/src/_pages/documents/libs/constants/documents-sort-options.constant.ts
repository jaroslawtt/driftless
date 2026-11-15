import {
  DocumentListScope,
  DocumentListSort,
  type DocumentListSortValue,
} from "@shared/index";
import {
  type DocumentsSortDirection,
  type DocumentsSortKey,
  type DocumentsSortParts,
  type DocumentsTab,
} from "../types/types";

type SortKeyOption = {
  // The sort menu's item and the table's column.
  label: string;
  // The card view's section heading, whichever the direction (ADR-0012,
  // decision 8). Not drawn for `edited`: ordered by the edit date the card
  // view has the groups Today, Previous 7 days and Earlier instead
  // (ADR-0015, decision 1).
  heading: string;
  // The menu's directions, the key's default first: the one the menu and a
  // column heading choose when the key is picked.
  directions: readonly [
    { direction: DocumentsSortDirection; label: string },
    { direction: DocumentsSortDirection; label: string },
  ];
};

const NEWEST_FIRST = [
  { direction: "desc", label: "Newest first" },
  { direction: "asc", label: "Oldest first" },
] as const;

// The keys of the list order (ADR-0012, decisions 3 and 8).
const DOCUMENTS_SORT_KEYS = {
  edited: {
    label: "Last edited",
    heading: "Recently edited",
    directions: NEWEST_FIRST,
  },
  created: {
    label: "Created",
    heading: "Recently created",
    directions: NEWEST_FIRST,
  },
  title: {
    label: "Title",
    heading: "By title",
    directions: [
      { direction: "asc", label: "A–Z" },
      { direction: "desc", label: "Z–A" },
    ],
  },
  deleted: {
    label: "Deleted",
    heading: "Recently deleted",
    directions: NEWEST_FIRST,
  },
  // Offered by the sort menu only while a `q` is set (ADR-0018, decision 5),
  // never by a column. The other direction does not exist
  // (getDocumentsSortValue never builds it) and the menu has no "Order" for
  // it.
  relevance: {
    label: "Relevance",
    heading: "Best matches",
    directions: NEWEST_FIRST,
  },
} as const satisfies Record<DocumentsSortKey, SortKeyOption>;

// The keys the sort menu offers on each tab, in its order: Trash puts
// "Deleted", its default, first; the other tabs have no `deleted-*`
// (their documents have no `trashed_at`).
// With a search `q` "Relevance" goes first, on every tab (the menu adds it).
const DOCUMENTS_TAB_SORT_KEYS = {
  [DocumentListScope.ALL]: ["edited", "created", "title"],
  [DocumentListScope.ARCHIVED]: ["edited", "created", "title"],
  [DocumentListScope.TRASHED]: ["deleted", "edited", "created", "title"],
} as const satisfies Record<DocumentsTab, readonly DocumentsSortKey[]>;

// Each order's key and direction, and the sort button's text for it: the
// key alone for its default direction, else with the direction. The type
// checks each key and direction against the value they are read from.
const DOCUMENTS_SORTS = {
  [DocumentListSort.EDITED_DESC]: {
    key: "edited",
    direction: "desc",
    label: "Last edited",
  },
  [DocumentListSort.EDITED_ASC]: {
    key: "edited",
    direction: "asc",
    label: "Last edited, oldest first",
  },
  [DocumentListSort.CREATED_DESC]: {
    key: "created",
    direction: "desc",
    label: "Created",
  },
  [DocumentListSort.CREATED_ASC]: {
    key: "created",
    direction: "asc",
    label: "Created, oldest first",
  },
  [DocumentListSort.TITLE_ASC]: {
    key: "title",
    direction: "asc",
    label: "Title A–Z",
  },
  [DocumentListSort.TITLE_DESC]: {
    key: "title",
    direction: "desc",
    label: "Title Z–A",
  },
  [DocumentListSort.DELETED_DESC]: {
    key: "deleted",
    direction: "desc",
    label: "Deleted",
  },
  [DocumentListSort.DELETED_ASC]: {
    key: "deleted",
    direction: "asc",
    label: "Deleted, oldest first",
  },
  [DocumentListSort.RELEVANCE_DESC]: {
    key: "relevance",
    direction: "desc",
    label: "Relevance",
  },
} as const satisfies {
  [TSort in DocumentListSortValue]: DocumentsSortParts<TSort> & {
    label: string;
  };
};

export { DOCUMENTS_SORT_KEYS, DOCUMENTS_SORTS, DOCUMENTS_TAB_SORT_KEYS };
