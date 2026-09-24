import { DOCUMENTS_SUMMARY } from "./documents-summary.constant";
import { AppRoute } from "~/libs/enums/enums";

// Only "All documents" has a page so far; the other sections link nowhere
// until their screens exist.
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
    href: "#",
    icon: "users",
    count: DOCUMENTS_SUMMARY.shared,
    isActive: false,
  },
  {
    label: "Recent",
    href: "#",
    icon: "clock",
    count: null,
    isActive: false,
  },
  {
    label: "Archive",
    href: "#",
    icon: "archive",
    count: DOCUMENTS_SUMMARY.archived,
    isActive: false,
  },
] as const;

export { SIDEBAR_NAV_ITEMS };
