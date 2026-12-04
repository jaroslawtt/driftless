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
  // The sort button's text and menu item, and the table's column.
  label: string;
  // The card view's section heading, whichever the direction (ADR-0012,
  // decision 8). Not drawn for `edited`: ordered by the edit date the card
  // view has the groups Today, Previous 7 days and Earlier instead
  // (ADR-0015, decision 1).
  heading: string;
  // The directions, the key's default first: the one the menu and a column
  // heading choose when the key is picked. The label names the sort
  // button's order half ("Order: Newest first").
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
  // (getDocumentsSortValue never builds it): the sort button's order half
  // is disabled for it and names it "Best match first" itself.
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

// Each order's key and direction. The type checks each key and direction
// against the value they are read from.
const DOCUMENTS_SORTS = {
  [DocumentListSort.EDITED_DESC]: {
    key: "edited",
    direction: "desc",
  },
  [DocumentListSort.EDITED_ASC]: {
    key: "edited",
    direction: "asc",
  },
  [DocumentListSort.CREATED_DESC]: {
    key: "created",
    direction: "desc",
  },
  [DocumentListSort.CREATED_ASC]: {
    key: "created",
    direction: "asc",
  },
  [DocumentListSort.TITLE_ASC]: {
    key: "title",
    direction: "asc",
  },
  [DocumentListSort.TITLE_DESC]: {
    key: "title",
    direction: "desc",
  },
  [DocumentListSort.DELETED_DESC]: {
    key: "deleted",
    direction: "desc",
  },
  [DocumentListSort.DELETED_ASC]: {
    key: "deleted",
    direction: "asc",
  },
  [DocumentListSort.RELEVANCE_DESC]: {
    key: "relevance",
    direction: "desc",
  },
} as const satisfies {
  [TSort in DocumentListSortValue]: DocumentsSortParts<TSort>;
};

export { DOCUMENTS_SORT_KEYS, DOCUMENTS_SORTS, DOCUMENTS_TAB_SORT_KEYS };
