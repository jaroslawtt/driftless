"use client";

import { type FC } from "react";
import { DOCUMENTS_TAB_COLUMNS } from "../../constants/constants";
import { type DocumentsTab } from "../../types/types";
import { useDocumentsColumns } from "../documents-columns-provider/documents-columns-provider";
import { Icon } from "~/libs/components/components";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";

type Properties = {
  tab: DocumentsTab;
  // The header's tool button classes, shared with its other buttons.
  className: string;
};

// The table's Columns button and its menu (ADR-0012, decisions 7 and 8): a
// checkbox per column the tab's table has — "Owner" and "Access"
// only on "All documents", "Versions", "Created", "Last edited" or, on Trash, "Deleted" —
// checked while the column is shown. "Name", the row selection and the
// row's "…" menu are not offered: they are always shown. A choice keeps
// the menu open (Radix closes it on select otherwise), so several columns
// change in one visit, by pointer or by Space and Enter; Escape closes it
// and focus goes back to the button. Radix names the menu by the button.
const DocumentsColumnsMenu: FC<Properties> = ({ tab, className }) => {
  const { hiddenColumns, setColumnHidden } = useDocumentsColumns();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className={className}>
          Columns
          <Icon name="chevronDown" className="size-[13px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {DOCUMENTS_TAB_COLUMNS[tab].map(({ column, label }) => (
          <DropdownMenuCheckboxItem
            key={column}
            checked={!hiddenColumns.includes(column)}
            onCheckedChange={(checked) => {
              setColumnHidden(column, !checked);
            }}
            onSelect={(event) => {
              event.preventDefault();
            }}
          >
            {label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { DocumentsColumnsMenu };
