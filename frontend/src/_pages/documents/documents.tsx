import { type FC } from "react";
import {
  DocumentsHeader,
  DocumentsSidebar,
  PinnedDocuments,
  RecentDocuments,
} from "./libs/components/components";
import { getCurrentUser } from "~/packages/users/api/api";

// The first page behind sign-in. Everything on it is static except the
// signed-in user in the sidebar footer. It awaits the user before rendering
// anything instead of streaming a shell with a Suspense boundary: the call is
// what decides whether the visitor may see the page at all, and a redirect
// raised before the first byte is a real HTTP redirect, while one raised
// inside a streamed boundary is left to client-side code.
const DocumentsPage: FC = async () => {
  const { fullName, email } = await getCurrentUser();

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <DocumentsSidebar fullName={fullName} email={email} />
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 py-7">
        <DocumentsHeader />
        <PinnedDocuments />
        <RecentDocuments />
      </main>
    </div>
  );
};

export { DocumentsPage };
