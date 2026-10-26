import { DocumentListScope } from "@shared/index";

// "All documents", "Archive" and "Trash" are the tabs of the Documents
// screen ("All documents" holds the shared documents too: there is no
// "Shared with me", ADR-0013, decision 3): each links to its list, is
// marked current while that list is on screen and then shows how many
// documents the list holds.
// The count shows only on the current item: the other lists' totals would
// cost more GET /documents requests on every render of the screen. "Recent"
// has no tab until its screen exists: the sidebar shows it as a disabled
// link.
const SIDEBAR_NAV_ITEMS = [
  { label: "All documents", icon: "file", tab: DocumentListScope.OWNED },
  { label: "Recent", icon: "clock", tab: null },
  { label: "Archive", icon: "archive", tab: DocumentListScope.ARCHIVED },
  { label: "Trash", icon: "trash", tab: DocumentListScope.TRASHED },
] as const;

export { SIDEBAR_NAV_ITEMS };
