import { DocumentListScope } from "@shared/index";
import { AppRoute } from "~/libs/enums/enums";

// The Documents screen's Trash tab (ADR-0011, decision 9), where Delete
// forever leads. Until ticket archive-and-trash/04 adds the tab, the
// screen reads an unknown `tab` as the user's own documents.
const TRASH_PATH = `${AppRoute.ROOT}?tab=${DocumentListScope.TRASHED}`;

export { TRASH_PATH };
