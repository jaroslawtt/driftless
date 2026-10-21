import { DocumentListScope } from "@shared/index";
import { type Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type FC, type ReactNode } from "react";
import {
  DocumentActionsProvider,
  DocumentsColumnsProvider,
  DocumentsEmptyState,
  DocumentsHeader,
  DocumentsNoResults,
  DocumentsSidebar,
  DocumentsTable,
  DocumentsTablePagination,
  RecentDocuments,
} from "./libs/components/components";
import {
  DOCUMENTS_HIDDEN_COLUMNS_COOKIE,
  DOCUMENTS_PAGE_SIZE,
  DOCUMENTS_TAB_TITLES,
} from "./libs/constants/constants";
import {
  getDocumentListItems,
  getDocumentsPath,
  getDocumentsQuery,
  getDocumentsSort,
  getDocumentsTab,
  getDocumentsView,
  getHiddenDocumentColumns,
  getPageNumber,
  getSharedDocumentListItems,
  removeDocumentsFilters,
} from "./libs/helpers/helpers";
import {
  type DocumentListItem,
  type DocumentsQuery,
  type DocumentsTab,
} from "./libs/types/types";
import { AvatarTone } from "~/libs/enums/enums";
import { getNameParts } from "~/libs/helpers/helpers";
import { getDocuments, getSharedDocuments } from "~/packages/documents/api/api";
import { getCurrentUser } from "~/packages/users/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type DocumentList = {
  items: DocumentListItem[];
  // The documents that match the filters, and the tab's without them.
  total: number;
  unfilteredTotal: number;
};

// One page of the tab's documents from GET /documents, as the lists draw
// them: the user's own, those shared with them (`scope=shared`), the
// user's archive or Trash (`scope=archived`, `scope=trashed`), with the
// URL's filters, order and search. One request, for the tab on screen.
const getDocumentList = async (
  tab: DocumentsTab,
  page: number,
  query: DocumentsQuery,
): Promise<DocumentList> => {
  const listQuery = { page, pageSize: DOCUMENTS_PAGE_SIZE };

  if (tab === DocumentListScope.SHARED) {
    const { items, total, unfilteredTotal } = await getSharedDocuments({
      ...listQuery,
      ...query,
    });

    return {
      items: getSharedDocumentListItems(items, new Date()),
      total,
      unfilteredTotal,
    };
  }

  // The user's own lists have no `owner` filter (getDocumentsQuery keeps
  // it only on "Shared with me").
  const { edited, title, q, sort } = query;
  const { items, total, unfilteredTotal } = await getDocuments(
    { ...listQuery, edited, title, q, sort },
    tab,
  );

  return {
    items: getDocumentListItems(items, new Date()),
    total,
    unfilteredTotal,
  };
};

// The first page behind sign-in: the signed-in user's documents from
// GET /documents. It awaits the user and the documents before rendering
// anything instead of streaming a shell with a Suspense boundary: the calls
// decide whether the visitor may see the page at all, and a redirect raised
// before the first byte is a real HTTP redirect, while one raised inside a
// streamed boundary is left to client-side code.
//
// `?tab=shared` lists the documents shared with the user instead ("Shared
// with me", ADR-0008), `?tab=archived` the user's archive and
// `?tab=trashed` their Trash (ADR-0011); any other `tab` is the user's own
// active documents. `?view=table`
// shows the documents as a table, a page of them at a time (`&page=2`);
// anything else shows the cards: the most recently edited documents. A page
// past the last one redirects to the last page of the same tab, so the URL
// always names the rows on screen. `edited`, `title`, `owner`, `q` and
// `sort` filter, search and order the list (ADR-0012, decision 5;
// getDocumentsQuery). With no documents at all, both views show the tab's
// empty state instead; with documents none of which matches the filters,
// "No documents match your filters".
//
// The table's hidden columns come from the `documents-hidden-columns`
// cookie (ADR-0012, decision 7), read here, so the server draws the table
// without them; Columns changes them in the browser and writes the cookie.
const DocumentsPage: FC<Properties> = async ({ searchParams }) => {
  const searchParameters = await searchParams;
  const {
    tab: tabParameter,
    view: viewParameter,
    page: pageParameter,
  } = searchParameters;
  const tab = getDocumentsTab(tabParameter);
  const view = getDocumentsView(viewParameter);
  const query = getDocumentsQuery(searchParameters, tab);
  const page = view === "table" ? getPageNumber(pageParameter) : 1;
  const [{ fullName, email }, list, cookieStore] = await Promise.all([
    getCurrentUser(),
    getDocumentList(tab, page, query),
    cookies(),
  ]);
  const hiddenColumns = getHiddenDocumentColumns(
    cookieStore.get(DOCUMENTS_HIDDEN_COLUMNS_COOKIE)?.value,
  );
  const pageCount = Math.max(1, Math.ceil(list.total / DOCUMENTS_PAGE_SIZE));

  if (list.items.length === 0 && page > pageCount) {
    redirect(getDocumentsPath({ tab, view, query, page: pageCount }));
  }

  const { initials } = getNameParts(fullName);

  const renderDocuments = (): ReactNode => {
    if (list.unfilteredTotal === 0) {
      return <DocumentsEmptyState tab={tab} />;
    }

    if (list.total === 0) {
      return (
        <DocumentsNoResults
          clearPath={getDocumentsPath({
            tab,
            ...(view === "table" ? { view } : {}),
            query: removeDocumentsFilters(query),
          })}
        />
      );
    }

    if (view === "table") {
      return (
        <>
          <DocumentsTable
            tab={tab}
            documents={list.items}
            query={query}
            page={page}
          />
          <DocumentsTablePagination
            tab={tab}
            query={query}
            page={page}
            pageCount={pageCount}
            pageSize={DOCUMENTS_PAGE_SIZE}
            itemCount={list.items.length}
            total={list.total}
          />
        </>
      );
    }

    return (
      <RecentDocuments
        tab={tab}
        documents={list.items}
        owner={{ initials, tone: AvatarTone.DARK }}
        sort={getDocumentsSort(tab, query)}
        total={list.total}
        tablePath={getDocumentsPath({ tab, view: "table", query })}
      />
    );
  };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <DocumentsSidebar
        fullName={fullName}
        email={email}
        tab={tab}
        view={view}
        query={query}
        documentCount={list.unfilteredTotal}
      />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        {/* The rows' "…" menus and the selection bar run their archive and
            Trash actions through it, one at a time; `path` is this URL,
            where a rejected session returns after sign-in. */}
        <DocumentActionsProvider
          path={getDocumentsPath({
            tab,
            ...(view === "table" ? { view } : {}),
            query,
            page,
          })}
        >
          {/* The table's hidden columns, for the header's Columns menu and
              the table. */}
          <DocumentsColumnsProvider hiddenColumns={hiddenColumns}>
            <DocumentsHeader
              tab={tab}
              view={view}
              query={query}
              documentCount={list.total}
              unfilteredCount={list.unfilteredTotal}
            />
            {renderDocuments()}
          </DocumentsColumnsProvider>
        </DocumentActionsProvider>
      </main>
    </div>
  );
};

// The tab's title: "Syncpad" for the user's own documents, as before, and
// the tab's heading before it for the others ("Shared with me · Syncpad",
// "Archive · Syncpad", "Trash · Syncpad").
const generateDocumentsMetadata = async ({
  searchParams,
}: Properties): Promise<Metadata> => {
  const { tab: tabParameter } = await searchParams;
  const tab = getDocumentsTab(tabParameter);

  return {
    title:
      tab === DocumentListScope.OWNED
        ? "Syncpad"
        : `${DOCUMENTS_TAB_TITLES[tab]} · Syncpad`,
  };
};

export { DocumentsPage, generateDocumentsMetadata };
