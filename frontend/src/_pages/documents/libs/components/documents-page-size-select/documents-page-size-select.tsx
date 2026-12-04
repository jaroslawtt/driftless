"use client";

import { useRouter } from "next/navigation";
import { type FC, startTransition, useId, useOptimistic } from "react";
import { DOCUMENTS_PAGE_SIZES } from "../../constants/constants";
import {
  getDocumentsPath,
  getPageForPageSize,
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

// "Rows per page" in the table's footer: 10, 25 or 50. A choice is written
// into the `documents-page-size` cookie, and the list is read again on the
// server, which takes the size from the cookie, as a page link does: the
// URL is replaced with the page that holds the first row on screen
// (getPageForPageSize; the filters, order and search kept, page 1 left
// out, `scroll: false` so the screen does not jump to the top), or, when
// that is the page on screen, the same URL is read again (router.refresh).
// The choice shows at once and stays until the new list is drawn.
const DocumentsPageSizeSelect: FC<Properties> = ({
  tab,
  query,
  page,
  pageSize,
}) => {
  const router = useRouter();
  const labelId = useId();
  const [shownPageSize, setShownPageSize] = useOptimistic(pageSize);

  const handleValueChange = (value: string): void => {
    const nextPageSize = DOCUMENTS_PAGE_SIZES.find(
      (option) => String(option) === value,
    );

    if (nextPageSize === undefined || nextPageSize === shownPageSize) {
      return;
    }

    const nextPage = getPageForPageSize({ page, pageSize, nextPageSize });

    startTransition(() => {
      setShownPageSize(nextPageSize);
      setDocumentsPageSizeCookie(nextPageSize);

      if (nextPage === page) {
        router.refresh();
      } else {
        router.replace(
          getDocumentsPath({ tab, view: "table", query, page: nextPage }),
          { scroll: false },
        );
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
