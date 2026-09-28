import { DocumentListScope } from "@shared/index";

// "All documents" and "Shared with me" are the two tabs of the Documents
// screen: each links to its list, is marked current while that list is on
// screen and then shows how many documents the list holds. The count shows
// only on the current item: the other list's total would cost a second
// GET /documents on every render of the screen. The others have no tab
// until their screens exist: the sidebar shows them as disabled links.
const SIDEBAR_NAV_ITEMS = [
  { label: "All documents", icon: "file", tab: DocumentListScope.OWNED },
  { label: "Shared with me", icon: "users", tab: DocumentListScope.SHARED },
  { label: "Recent", icon: "clock", tab: null },
  { label: "Archive", icon: "archive", tab: null },
] as const;

export { SIDEBAR_NAV_ITEMS };
