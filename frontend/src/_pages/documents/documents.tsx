import { DocumentListScope } from "@shared/index";
import { type Metadata } from "next";
import { redirect } from "next/navigation";
import { type FC, type ReactNode } from "react";
import {
  DocumentActionsProvider,
  DocumentsEmptyState,
  DocumentsHeader,
  DocumentsSidebar,
  DocumentsTable,
  DocumentsTablePagination,
  RecentDocuments,
} from "./libs/components/components";
import {
  DOCUMENTS_PAGE_SIZE,
  DOCUMENTS_TAB_TITLES,
} from "./libs/constants/constants";
import {
  getDocumentListItems,
  getDocumentsPath,
  getDocumentsTab,
  getDocumentsView,
  getPageNumber,
  getSharedDocumentListItems,
} from "./libs/helpers/helpers";
import { type DocumentListItem, type DocumentsTab } from "./libs/types/types";
import { AvatarTone } from "~/libs/enums/enums";
import { getNameParts } from "~/libs/helpers/helpers";
import { getDocuments, getSharedDocuments } from "~/packages/documents/api/api";
import { getCurrentUser } from "~/packages/users/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type DocumentList = {
  items: DocumentListItem[];
  total: number;
};

// One page of the tab's documents from GET /documents, as the lists draw
// them: the user's own, those shared with them (`scope=shared`), the
// user's archive or Trash (`scope=archived`, `scope=trashed`). One request,
// for the tab on screen.
const getDocumentList = async (
  tab: DocumentsTab,
  page: number,
): Promise<DocumentList> => {
  if (tab === DocumentListScope.SHARED) {
    const { items, total } = await getSharedDocuments({
      page,
      pageSize: DOCUMENTS_PAGE_SIZE,
    });

    return { items: getSharedDocumentListItems(items, new Date()), total };
  }

  const { items, total } = await getDocuments(
    { page, pageSize: DOCUMENTS_PAGE_SIZE },
    tab,
  );

  return { items: getDocumentListItems(items, new Date()), total };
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
// always names the rows on screen. With no documents at all, both views
// show the tab's empty state instead.
const DocumentsPage: FC<Properties> = async ({ searchParams }) => {
  const {
    tab: tabParameter,
    view: viewParameter,
    page: pageParameter,
  } = await searchParams;
  const tab = getDocumentsTab(tabParameter);
  const view = getDocumentsView(viewParameter);
  const page = view === "table" ? getPageNumber(pageParameter) : 1;
  const [{ fullName, email }, list] = await Promise.all([
    getCurrentUser(),
    getDocumentList(tab, page),
  ]);
  const pageCount = Math.max(1, Math.ceil(list.total / DOCUMENTS_PAGE_SIZE));

  if (list.items.length === 0 && page > pageCount) {
    redirect(getDocumentsPath({ tab, view, page: pageCount }));
  }

  const { initials } = getNameParts(fullName);

  const renderDocuments = (): ReactNode => {
    if (list.total === 0) {
      return <DocumentsEmptyState tab={tab} />;
    }

    if (view === "table") {
      return (
        <>
          <DocumentsTable key={page} tab={tab} documents={list.items} />
          <DocumentsTablePagination
            tab={tab}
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
      />
    );
  };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <DocumentsSidebar
        fullName={fullName}
        email={email}
        tab={tab}
        documentCount={list.total}
      />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        {/* The rows' "…" menus and the selection bar run their archive and
            Trash actions through it, one at a time; `path` is this URL,
            where a rejected session returns after sign-in. */}
        <DocumentActionsProvider
          path={getDocumentsPath({
            tab,
            ...(view === "table" ? { view } : {}),
            page,
          })}
        >
          <DocumentsHeader tab={tab} view={view} documentCount={list.total} />
          {renderDocuments()}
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
