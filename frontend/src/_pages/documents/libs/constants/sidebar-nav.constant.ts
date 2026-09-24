import { DOCUMENTS_SUMMARY } from "./documents-summary.constant";
import { AppRoute } from "~/libs/enums/enums";

// Only "All documents" has a page so far. The others have no href until
// their screens exist: the sidebar shows them as disabled links.
const SIDEBAR_NAV_ITEMS = [
  {
    label: "All documents",
    href: AppRoute.ROOT,
    icon: "file",
    count: DOCUMENTS_SUMMARY.total,
    isActive: true,
  },
  {
    label: "Shared with me",
    href: null,
    icon: "users",
    count: DOCUMENTS_SUMMARY.shared,
    isActive: false,
  },
  {
    label: "Recent",
    href: null,
    icon: "clock",
    count: null,
    isActive: false,
  },
  {
    label: "Archive",
    href: null,
    icon: "archive",
    count: DOCUMENTS_SUMMARY.archived,
    isActive: false,
  },
] as const;

export { SIDEBAR_NAV_ITEMS };
