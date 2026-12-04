"use client";

import { useRouter } from "next/navigation";
import { type FC, startTransition, useId, useOptimistic, useRef } from "react";
import { DOCUMENTS_PAGE_SIZES } from "../../constants/constants";
import {
  getDocumentsPath,
  getPageForPageSize,
  getPageSizeNavigation,
  setDocumentsPageSizeCookie,
} from "../../helpers/helpers";
import {
  type DocumentsPageSize,
  type DocumentsQuery,
  type DocumentsTab,
} from "../../types/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/libs/components/ui/ui";

type Properties = {
  tab: DocumentsTab;
  // The filters, order and search the new page keeps.
  query: DocumentsQuery;
  page: number;
  // The size the page on screen was drawn with.
  pageSize: DocumentsPageSize;
};

// The last change of size: the page and size on screen when it was made,
// and the page it asked for. While the screen still shows `from`, that
// request is in flight.
type PageSizeRequest = {
  from: { page: number; pageSize: DocumentsPageSize };
  toPage: number;
};

// "Rows per page" in the table's footer: 10, 25 or 50. A choice is written
// into the `documents-page-size` cookie, and the list is read again on the
// server, which takes the size from the cookie, as a page link does: the
// URL is replaced with the page that holds the first row on screen
// (getPageForPageSize; the filters, order and search kept, page 1 left
// out, `scroll: false` so the screen does not jump to the top), or, when
// that is the page on screen, the same URL is read again (router.refresh).
// The choice shows at once and stays until the new list is drawn. A second
// choice made before that list arrives still counts from the list on
// screen, but is weighed against the page the first one asked for
// (getPageSizeNavigation).
const DocumentsPageSizeSelect: FC<Properties> = ({
  tab,
  query,
  page,
  pageSize,
}) => {
  const router = useRouter();
  const labelId = useId();
  const [shownPageSize, setShownPageSize] = useOptimistic(pageSize);
  const requestRef = useRef<PageSizeRequest | null>(null);

  const handleValueChange = (value: string): void => {
    const nextPageSize = DOCUMENTS_PAGE_SIZES.find(
      (option) => String(option) === value,
    );

    if (nextPageSize === undefined || nextPageSize === shownPageSize) {
      return;
    }

    const nextPage = getPageForPageSize({ page, pageSize, nextPageSize });
    const request = requestRef.current;
    const isPending =
      request !== null &&
      request.from.page === page &&
      request.from.pageSize === pageSize;
    // The page the URL holds once the navigation in flight, if any, lands.
    const urlPage = isPending ? request.toPage : page;

    const { replacePage, refresh } = getPageSizeNavigation({
      page,
      urlPage,
      nextPage,
    });

    requestRef.current = { from: { page, pageSize }, toPage: nextPage };

    startTransition(() => {
      setShownPageSize(nextPageSize);
      setDocumentsPageSizeCookie(nextPageSize);

      if (replacePage !== null) {
        router.replace(
          getDocumentsPath({ tab, view: "table", query, page: replacePage }),
          { scroll: false },
        );
      }

      if (refresh) {
        router.refresh();
      }
    });
  };

  return (
    <div className="mr-3 flex items-center gap-2">
      <p id={labelId} className="text-[12.5px] text-foreground-700">
        Rows per page
      </p>
      <Select value={String(shownPageSize)} onValueChange={handleValueChange}>
        <SelectTrigger
          size="sm"
          aria-labelledby={labelId}
          className="w-[68px] text-[12.5px] text-foreground"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="min-w-[68px]">
          {DOCUMENTS_PAGE_SIZES.map((option) => (
            <SelectItem
              key={option}
              value={String(option)}
              className="text-[12.5px]"
            >
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

export { DocumentsPageSizeSelect };
