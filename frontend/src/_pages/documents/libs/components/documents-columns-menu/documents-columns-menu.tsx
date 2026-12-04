"use client";

import { type FC, type ReactNode } from "react";
import {
  DOCUMENTS_COLUMN_ICONS,
  DOCUMENTS_DEFAULT_HIDDEN_COLUMNS,
  DOCUMENTS_TAB_COLUMNS,
} from "../../constants/constants";
import { type DocumentsColumn, type DocumentsTab } from "../../types/types";
import { useDocumentsColumns } from "../documents-columns-provider/documents-columns-provider";
import { Icon, type IconName } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  tab: DocumentsTab;
  // The header's tool button classes, shared with its other buttons.
  className: string;
};

// The icon of the table's "Name" heading, which the menu's locked row shows.
const NAME_ICON: IconName = "type";

const ITEM_ICON_CLASS = "size-3.5 shrink-0 text-foreground-400";

const FOOTER_ITEM_CLASS =
  "h-7 px-2 text-[12px] text-foreground-700 focus:text-foreground";

const isDefaultChoice = (
  hiddenColumns: readonly DocumentsColumn[],
): boolean => {
  const defaults: readonly DocumentsColumn[] = DOCUMENTS_DEFAULT_HIDDEN_COLUMNS;

  return (
    hiddenColumns.length === defaults.length &&
    defaults.every((column) => hiddenColumns.includes(column))
  );
};

// Keeps the menu open on a choice: Radix closes it on select otherwise.
const keepOpen = (event: Event): void => {
  event.preventDefault();
};

type ItemLabelProperties = { icon: IconName; children: ReactNode };

const ItemLabel: FC<ItemLabelProperties> = ({ icon, children }) => {
  return (
    <>
      <Icon name={icon} className={ITEM_ICON_CLASS} />
      {children}
    </>
  );
};

// The table's Columns button and its menu (ADR-0012, decisions 7 and 8),
// a checklist. The button counts the shown columns, "Name" included:
// "6/7" on "All documents" with the default choice, its name says it in
// words ("Columns, 6 of 7 shown"). The menu, "Show in table", opens with
// "Name", checked and disabled with a lock, as it is always shown; then a
// checkbox per column the tab's table has — "Owner" and "Access" only on
// "All documents", "Versions", "Created", "Last edited" or, on Trash,
// "Deleted" — each with its heading's icon, checked while the column is
// shown. Below, "Show all" shows this tab's hidden columns and "Reset"
// goes back to the default choice (only "Created" hidden); each is
// disabled when it would change nothing. The row selection and the row's
// "…" menu are not offered. A choice keeps the menu open, so several
// columns change in one visit, by pointer or by Space and Enter; Escape
// closes it and focus goes back to the button. Radix names the menu by the
// button.
const DocumentsColumnsMenu: FC<Properties> = ({ tab, className }) => {
  const { hiddenColumns, setColumnHidden, setHiddenColumns } =
    useDocumentsColumns();
  const tabColumns = DOCUMENTS_TAB_COLUMNS[tab];
  const tabHidden = tabColumns.filter(({ column }) => {
    return hiddenColumns.includes(column);
  });
  const total = tabColumns.length + 1;
  const shown = total - tabHidden.length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={className}
          aria-label={`Columns, ${String(shown)} of ${String(total)} shown`}
        >
          <Icon name="columns" className="size-3.5" />
          Columns
          <span
            aria-hidden="true"
            className="rounded-full bg-muted px-1.5 text-[11.5px] leading-[18px] text-muted-foreground tabular-nums"
          >
            {`${String(shown)}/${String(total)}`}
          </span>
          <Icon name="chevronDown" className="size-[13px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[220px]">
        <DropdownMenuLabel>Show in table</DropdownMenuLabel>
        <DropdownMenuCheckboxItem
          checked
          disabled
          aria-label="Name, always shown"
          title="Name is always shown"
        >
          <ItemLabel icon={NAME_ICON}>Name</ItemLabel>
          <Icon
            name="lock"
            className="ml-auto size-3 shrink-0 text-muted-foreground"
          />
        </DropdownMenuCheckboxItem>
        {tabColumns.map(({ column, label }) => {
          const isShown = !hiddenColumns.includes(column);

          return (
            <DropdownMenuCheckboxItem
              key={column}
              checked={isShown}
              onCheckedChange={(checked) => {
                setColumnHidden(column, !checked);
              }}
              onSelect={keepOpen}
            >
              <ItemLabel icon={DOCUMENTS_COLUMN_ICONS[column]}>
                <span className={cn(!isShown && "text-muted-foreground")}>
                  {label}
                </span>
              </ItemLabel>
            </DropdownMenuCheckboxItem>
          );
        })}
        <DropdownMenuSeparator />
        <div className="flex items-center justify-between">
          <DropdownMenuItem
            className={FOOTER_ITEM_CLASS}
            disabled={tabHidden.length === 0}
            onSelect={(event) => {
              keepOpen(event);
              setHiddenColumns(
                hiddenColumns.filter((column) => {
                  return !tabColumns.some((item) => item.column === column);
                }),
              );
            }}
          >
            Show all
          </DropdownMenuItem>
          <DropdownMenuItem
            className={FOOTER_ITEM_CLASS}
            disabled={isDefaultChoice(hiddenColumns)}
            onSelect={(event) => {
              keepOpen(event);
              setHiddenColumns(DOCUMENTS_DEFAULT_HIDDEN_COLUMNS);
            }}
          >
            <Icon name="rotateCcw" className="size-3" />
            Reset
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { DocumentsColumnsMenu };
