"use client";

import { type DocumentListSortValue } from "@shared/index";
import { useRouter } from "next/navigation";
import { type FC, useId } from "react";
import {
  DOCUMENTS_SORT_KEYS,
  DOCUMENTS_SORTS,
  DOCUMENTS_TAB_SORT_KEYS,
} from "../../constants/constants";
import {
  getDocumentsKeySort,
  getDocumentsSort,
  getDocumentsSortPath,
  getDocumentsSortValue,
} from "../../helpers/helpers";
import {
  type DocumentsQuery,
  type DocumentsSortKey,
  type DocumentsTab,
  type DocumentsView,
} from "../../types/types";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";

type Properties = {
  tab: DocumentsTab;
  view: DocumentsView;
  // The list's filters, order and search, from the URL.
  query: DocumentsQuery;
  // The header's tool button classes, shared with its other buttons.
  className: string;
};

// The header's sort button and its menu, in both views (ADR-0012, decisions
// 3 and 8): the key — "Last edited", "Created", "Title", on Trash "Deleted"
// first — and the direction, "Newest first" / "Oldest first" or, for the
// title, "A–Z" / "Z–A". Another key takes its default direction; the
// checked key or direction changes nothing. A choice
// replaces the URL with the first page of the list in that order, the
// filters and search kept and the default order left out (relevance with a search); `scroll:
// false` keeps Next from scrolling to and focusing the page segment, so
// focus goes back to the button, which the page keeps across the change.
// The button names the order on screen ("Title A–Z"; "Sort by Title A–Z"
// to a screen reader), and Radix names the menu by the button.
const DocumentsSortMenu: FC<Properties> = ({ tab, view, query, className }) => {
  const router = useRouter();
  const id = useId();
  const sort = getDocumentsSort(tab, query);
  const { key, direction, label } = DOCUMENTS_SORTS[sort];
  // "Relevance" is a choice only while a search is set, first (ADR-0018,
  // decision 5); it has one direction, so no "Order" group for it.
  const keys: readonly DocumentsSortKey[] =
    query.q === undefined
      ? DOCUMENTS_TAB_SORT_KEYS[tab]
      : ["relevance", ...DOCUMENTS_TAB_SORT_KEYS[tab]];
  const keyLabelId = `${id}-key`;
  const directionLabelId = `${id}-direction`;

  const choose = (next: DocumentListSortValue): void => {
    if (next !== sort) {
      router.replace(getDocumentsSortPath({ tab, view, query, sort: next }), {
        scroll: false,
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`Sort by ${label}`}
          className={className}
        >
          {label}
          <Icon name="chevronDown" className="size-[13px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel id={keyLabelId}>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          aria-labelledby={keyLabelId}
          value={key}
          onValueChange={(value) => {
            const nextKey = keys.find((option) => option === value);

            // Radix calls this for the checked item too; the current key
            // keeps its direction (and the page).
            if (nextKey !== undefined && nextKey !== key) {
              choose(getDocumentsKeySort(nextKey, sort));
            }
          }}
        >
          {keys.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {DOCUMENTS_SORT_KEYS[option].label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {key === "relevance" ? null : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel id={directionLabelId}>Order</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-labelledby={directionLabelId}
              value={direction}
              onValueChange={(value) => {
                const option = DOCUMENTS_SORT_KEYS[key].directions.find(
                  ({ direction: optionDirection }) => optionDirection === value,
                );

                if (option !== undefined) {
                  choose(getDocumentsSortValue(key, option.direction));
                }
              }}
            >
              {DOCUMENTS_SORT_KEYS[key].directions.map((option) => (
                <DropdownMenuRadioItem
                  key={option.direction}
                  value={option.direction}
                >
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { DocumentsSortMenu };
