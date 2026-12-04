"use client";

import {
  createContext,
  type FC,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  DOCUMENTS_COLUMNS,
  DOCUMENTS_HIDDEN_COLUMNS_COOKIE,
} from "../../constants/constants";
import {
  getHiddenDocumentColumns,
  setHiddenDocumentColumnsCookie,
} from "../../helpers/helpers";
import { type DocumentsColumn } from "../../types/types";

type DocumentsColumnsContextValue = {
  hiddenColumns: readonly DocumentsColumn[];
  setColumnHidden: (column: DocumentsColumn, isHidden: boolean) => void;
  // Replaces the whole choice: the Columns menu's "Show all" and "Reset".
  setHiddenColumns: (columns: readonly DocumentsColumn[]) => void;
};

const DocumentsColumnsContext =
  createContext<DocumentsColumnsContextValue | null>(null);

const COOKIE_PREFIX = `${DOCUMENTS_HIDDEN_COLUMNS_COOKIE}=`;

// The cookie's value as Next's `cookies()` reads it on the server: decoded,
// `undefined` when it is missing or does not decode.
const readCookieValue = (): string | undefined => {
  const pair = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(COOKIE_PREFIX));

  if (pair === undefined) {
    return undefined;
  }

  try {
    return decodeURIComponent(pair.slice(COOKIE_PREFIX.length));
  } catch {
    return undefined;
  }
};

// One snapshot per cookie value, so useSyncExternalStore sees the same
// array until the cookie changes.
let snapshotValue: string | undefined;
let snapshot: readonly DocumentsColumn[] | null = null;

const getSnapshot = (): readonly DocumentsColumn[] => {
  const value = readCookieValue();

  if (snapshot === null || value !== snapshotValue) {
    snapshotValue = value;
    snapshot = getHiddenDocumentColumns(value);
  }

  return snapshot;
};

const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

type Properties = {
  // The columns the request's `documents-hidden-columns` cookie hides, read
  // by the page on the server.
  hiddenColumns: readonly DocumentsColumn[];
  children: ReactNode;
};

// The table's hidden columns (ADR-0012, decision 7), shared by the header's
// Columns menu and the table. The cookie is the state: the server draws
// the table from the value it read (`hiddenColumns`, also the snapshot
// hydration renders with), and in the browser the provider reads
// `document.cookie` (useSyncExternalStore), so a page Next restores from
// its back/forward cache with an older server value still shows the
// current choice, and the next change starts from it. A change writes the
// cookie and tells every provider to read it again: the table drops or
// adds the column at once, without reading the list again. A choice made
// in another browser tab shows on the next render of this one.
const DocumentsColumnsProvider: FC<Properties> = ({
  hiddenColumns: serverHiddenColumns,
  children,
}) => {
  const hiddenColumns = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => serverHiddenColumns,
  );

  const setHiddenColumns = useCallback(
    (columns: readonly DocumentsColumn[]): void => {
      setHiddenDocumentColumnsCookie(
        DOCUMENTS_COLUMNS.filter((name) => columns.includes(name)),
      );
      for (const listener of listeners) {
        listener();
      }
    },
    [],
  );

  const setColumnHidden = useCallback(
    (column: DocumentsColumn, isHidden: boolean): void => {
      const current = getSnapshot();

      setHiddenColumns(
        DOCUMENTS_COLUMNS.filter((name) => {
          return name === column ? isHidden : current.includes(name);
        }),
      );
    },
    [setHiddenColumns],
  );

  const value = useMemo(
    () => ({ hiddenColumns, setColumnHidden, setHiddenColumns }),
    [hiddenColumns, setColumnHidden, setHiddenColumns],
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
