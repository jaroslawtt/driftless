import Link from "next/link";
import { type FC } from "react";
import { getDocumentsPath } from "../../helpers/helpers";
import { type DocumentsQuery, type DocumentsTab } from "../../types/types";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";

type Properties = {
  tab: DocumentsTab;
  // The filters, order and search every page link keeps.
  query: DocumentsQuery;
  page: number;
  pageCount: number;
  pageSize: number;
  // Rows on this page, and documents in all.
  itemCount: number;
  total: number;
};

// A disabled button keeps full opacity and takes the design's fill and
// faint icon instead of the shadcn fade; the faint grey is an icon on a
// disabled control, so it is exempt from the contrast minimum.
const PAGE_BUTTON_CLASS =
  "size-[30px] rounded-md text-foreground-700 disabled:bg-row-selected disabled:text-foreground-300 disabled:opacity-100";

// Pages are links to `/?view=table&page=N` (`/?tab=shared&view=table&page=N`
// on "Shared with me", with the list's filters, order and search between
// `view` and `page`), so a page survives a reload and can be shared. A
// step that would go nowhere (First and Previous on the first page, Next
// and Last on the last) is a disabled button instead.
const DocumentsTablePagination: FC<Properties> = ({
  tab,
  query,
  page,
  pageCount,
  pageSize,
  itemCount,
  total,
}) => {
  const first = (page - 1) * pageSize + 1;
  const last = first + itemCount - 1;
  const steps = [
    { label: "First page", icon: "firstPage", target: 1 },
    { label: "Previous page", icon: "previousPage", target: page - 1 },
    { label: "Next page", icon: "nextPage", target: page + 1 },
    { label: "Last page", icon: "lastPage", target: pageCount },
  ] as const;

  return (
    <div className="flex items-center justify-between pt-3.5">
      <p className="text-[12.5px] text-muted-foreground">
        Showing {first}&ndash;{last} of {total} documents
      </p>
      <div className="flex items-center gap-3">
        <p className="text-[12.5px] text-foreground-700">
          Page <strong className="font-medium">{page}</strong> of {pageCount}
        </p>
        <nav aria-label="Pagination" className="flex gap-1">
          {steps.map(({ label, icon, target }) => {
            const content = <Icon name={icon} className="size-3.5" />;

            return target < 1 || target > pageCount || target === page ? (
              <Button
                key={label}
                type="button"
                variant="outline"
                size="icon"
                aria-label={label}
                disabled
                className={PAGE_BUTTON_CLASS}
              >
                {content}
              </Button>
            ) : (
              <Button
                key={label}
                asChild
                variant="outline"
                size="icon"
                className={PAGE_BUTTON_CLASS}
              >
                <Link
                  href={getDocumentsPath({
                    tab,
                    view: "table",
                    query,
                    page: target,
                  })}
                  aria-label={label}
                >
                  {content}
                </Link>
              </Button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};

export { DocumentsTablePagination };
