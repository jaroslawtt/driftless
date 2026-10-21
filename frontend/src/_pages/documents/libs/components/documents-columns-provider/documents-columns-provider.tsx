"use client";

import {
  createContext,
  type FC,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { DOCUMENTS_COLUMNS } from "../../constants/constants";
import { setHiddenDocumentColumnsCookie } from "../../helpers/helpers";
import { type DocumentsColumn } from "../../types/types";

type DocumentsColumnsContextValue = {
  hiddenColumns: readonly DocumentsColumn[];
  setColumnHidden: (column: DocumentsColumn, isHidden: boolean) => void;
};

const DocumentsColumnsContext =
  createContext<DocumentsColumnsContextValue | null>(null);

type Properties = {
  // The columns the request's `documents-hidden-columns` cookie hides, read
  // by the page on the server.
  hiddenColumns: readonly DocumentsColumn[];
  children: ReactNode;
};

// The table's hidden columns (ADR-0012, decision 7), shared by the header's
// Columns menu and the table. It starts from the cookie the server read,
// so the server draws the table without those columns and nothing moves
// at mount. A change is client state: the table drops or adds the column
// at once, without reading the list again, and the cookie is written in
// the same handler for the next page load. The page keeps the provider
// mounted across its own navigations (another page, order or filter), so
// the choice holds; a choice made in another browser tab shows on the
// next full load.
const DocumentsColumnsProvider: FC<Properties> = ({
  hiddenColumns: initialHiddenColumns,
  children,
}) => {
  const [hiddenColumns, setHiddenColumns] = useState(initialHiddenColumns);

  const setColumnHidden = useCallback(
    (column: DocumentsColumn, isHidden: boolean): void => {
      const next = DOCUMENTS_COLUMNS.filter((name) => {
        return name === column ? isHidden : hiddenColumns.includes(name);
      });

      setHiddenColumns(next);
      setHiddenDocumentColumnsCookie(next);
    },
    [hiddenColumns],
  );

  const value = useMemo(
    () => ({ hiddenColumns, setColumnHidden }),
    [hiddenColumns, setColumnHidden],
  );

  return (
    <DocumentsColumnsContext value={value}>{children}</DocumentsColumnsContext>
  );
};

const useDocumentsColumns = (): DocumentsColumnsContextValue => {
  const value = useContext(DocumentsColumnsContext);

  if (value === null) {
    throw new Error(
      "useDocumentsColumns must be used inside DocumentsColumnsProvider",
    );
  }

  return value;
};

export { DocumentsColumnsProvider, useDocumentsColumns };
