import { type FC } from "react";
import {
  DocumentsHeader,
  DocumentsSidebar,
  DocumentsTable,
  DocumentsTablePagination,
  PinnedDocuments,
  RecentDocuments,
} from "./libs/components/components";
import { getDocumentsView } from "./libs/helpers/helpers";
import { getCurrentUser } from "~/packages/users/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// The first page behind sign-in. Everything on it is static except the
// signed-in user in the sidebar footer. It awaits the user before rendering
// anything instead of streaming a shell with a Suspense boundary: the call is
// what decides whether the visitor may see the page at all, and a redirect
// raised before the first byte is a real HTTP redirect, while one raised
// inside a streamed boundary is left to client-side code.
//
// `?view=table` shows every document as a table; anything else shows the
// cards (Pinned and Recently edited).
const DocumentsPage: FC<Properties> = async ({ searchParams }) => {
  const [{ fullName, email }, { view: viewParameter }] = await Promise.all([
    getCurrentUser(),
    searchParams,
  ]);
  const view = getDocumentsView(viewParameter);

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <DocumentsSidebar fullName={fullName} email={email} />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        <DocumentsHeader view={view} />
        {view === "table" ? (
          <>
            <DocumentsTable />
            <DocumentsTablePagination />
          </>
        ) : (
          <>
            <PinnedDocuments />
            <RecentDocuments />
          </>
        )}
      </main>
    </div>
  );
};

export { DocumentsPage };
