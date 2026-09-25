import { redirect } from "next/navigation";
import { type FC, type ReactNode } from "react";
import {
  DocumentsEmptyState,
  DocumentsHeader,
  DocumentsSidebar,
  DocumentsTable,
  DocumentsTablePagination,
  RecentDocuments,
} from "./libs/components/components";
import { DOCUMENTS_PAGE_SIZE } from "./libs/constants/constants";
import {
  getDocumentListItems,
  getDocumentsView,
  getPageNumber,
  getTablePagePath,
} from "./libs/helpers/helpers";
import { AvatarTone } from "~/libs/enums/enums";
import { getNameParts } from "~/libs/helpers/helpers";
import { getDocuments } from "~/packages/documents/api/api";
import { getCurrentUser } from "~/packages/users/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// The first page behind sign-in: the signed-in user's documents from
// GET /documents. It awaits the user and the documents before rendering
// anything instead of streaming a shell with a Suspense boundary: the calls
// decide whether the visitor may see the page at all, and a redirect raised
// before the first byte is a real HTTP redirect, while one raised inside a
// streamed boundary is left to client-side code.
//
// `?view=table` shows the documents as a table, a page of them at a time
// (`&page=2`); anything else shows the cards: the most recently edited
// documents. A page past the last one redirects to the last page, so the
// URL always names the rows on screen. With no documents at all, both views
// show the empty state instead.
const DocumentsPage: FC<Properties> = async ({ searchParams }) => {
  const { view: viewParameter, page: pageParameter } = await searchParams;
  const view = getDocumentsView(viewParameter);
  const page = view === "table" ? getPageNumber(pageParameter) : 1;
  const [{ fullName, email }, list] = await Promise.all([
    getCurrentUser(),
    getDocuments({ page, pageSize: DOCUMENTS_PAGE_SIZE }),
  ]);
  const pageCount = Math.max(1, Math.ceil(list.total / DOCUMENTS_PAGE_SIZE));

  if (list.items.length === 0 && page > pageCount) {
    redirect(getTablePagePath(pageCount));
  }

  const documents = getDocumentListItems(list.items, new Date());
  const { initials } = getNameParts(fullName);

  const renderDocuments = (): ReactNode => {
    if (list.total === 0) {
      return <DocumentsEmptyState />;
    }

    if (view === "table") {
      return (
        <>
          <DocumentsTable key={page} documents={documents} />
          <DocumentsTablePagination
            page={page}
            pageCount={pageCount}
            pageSize={DOCUMENTS_PAGE_SIZE}
            itemCount={documents.length}
            total={list.total}
          />
        </>
      );
    }

    return (
      <RecentDocuments
        documents={documents}
        owner={{ initials, tone: AvatarTone.DARK }}
      />
    );
  };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <DocumentsSidebar
        fullName={fullName}
        email={email}
        documentCount={list.total}
      />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        <DocumentsHeader view={view} documentCount={list.total} />
        {renderDocuments()}
      </main>
    </div>
  );
};

export { DocumentsPage };
