import { AppRoute } from "~/libs/enums/enums";

// Only "All documents" has a page so far, and only it shows a count: how
// many documents the user has. The others have no href until their screens
// exist: the sidebar shows them as disabled links, with no count until
// there is data behind one.
const SIDEBAR_NAV_ITEMS = [
  {
    label: "All documents",
    href: AppRoute.ROOT,
    icon: "file",
    showsDocumentCount: true,
    isActive: true,
  },
  {
    label: "Shared with me",
    href: null,
    icon: "users",
    showsDocumentCount: false,
    isActive: false,
  },
  {
    label: "Recent",
    href: null,
    icon: "clock",
    showsDocumentCount: false,
    isActive: false,
  },
  {
    label: "Archive",
    href: null,
    icon: "archive",
    showsDocumentCount: false,
    isActive: false,
  },
] as const;

export { SIDEBAR_NAV_ITEMS };
