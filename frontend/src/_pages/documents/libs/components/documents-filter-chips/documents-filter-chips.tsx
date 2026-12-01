"use client";

import { XIcon } from "lucide-react";
import { type FC } from "react";
import {
  DOCUMENTS_EDITED_OPTIONS,
  DOCUMENTS_FILTER_BUTTON_ID,
} from "../../constants/constants";
import {
  type DocumentsFilterName,
  useDocumentsFilter,
} from "../documents-filter-provider/documents-filter-provider";

type Chip = {
  name: DocumentsFilterName;
  label: string;
  value: string;
};

const FILTER_LABELS = {
  edited: "Edited",
  title: "Title",
} as const satisfies Record<DocumentsFilterName, string>;

// The chip leaves with the URL: focus goes to the Filter button first,
// which stays.
const focusFilterButton = (): void => {
  globalThis.document.getElementById(DOCUMENTS_FILTER_BUTTON_ID)?.focus();
};

// The filters on screen under the heading, from the URL: "Edited · Today",
// "Title · “offsite”", each with × removing that one filter, and "Clear
// all", which also drops the search `q` as the panel's Clear does; nothing
// while no filter is set. The search has its own chip next to Filter.
const DocumentsFilterChips: FC = () => {
  const { query, removeFilter, clearFilters } = useDocumentsFilter();
  const editedLabel = DOCUMENTS_EDITED_OPTIONS.find(
    ({ value }) => value === query.edited,
  )?.label;
  const chips: Chip[] = [];

  if (editedLabel !== undefined) {
    chips.push({
      name: "edited",
      label: FILTER_LABELS.edited,
      value: editedLabel,
    });
  }

  if (query.title !== undefined) {
    chips.push({
      name: "title",
      label: FILTER_LABELS.title,
      value: `“${query.title}”`,
    });
  }

  if (chips.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <ul aria-label="Active filters" className="flex flex-wrap gap-1.5">
        {chips.map(({ name, label, value }) => (
          <li
            key={name}
            className="flex h-7 max-w-[280px] items-center gap-0.5 rounded-full border border-border bg-muted pr-0.5 pl-2.5 text-[12.5px]"
          >
            <span title={`${label} · ${value}`} className="truncate">
              <span className="text-muted-foreground">{`${label} · `}</span>
              <span className="text-foreground-700">{value}</span>
            </span>
            <button
              type="button"
              aria-label={`Remove ${label} filter`}
              onClick={() => {
                focusFilterButton();
                removeFilter(name);
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded-full text-foreground-600 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" className="size-3" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          focusFilterButton();
          clearFilters();
        }}
        className="h-7 rounded-md px-1.5 text-[12.5px] text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        Clear all
      </button>
    </div>
  );
};

export { DocumentsFilterChips };
