import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { type FC } from "react";
import {
  DocumentBody,
  EditorStatusBar,
  EditorTopBar,
  FormattingToolbar,
  RecentDocumentsNav,
} from "./libs/components/components";
import { getEditorDocument } from "./libs/helpers/helpers";
import { AppSidebar } from "~/libs/components/components";
import { getCurrentUser } from "~/packages/users/api/api";
import { userSignOutAction } from "~/packages/users/users";

type Properties = {
  params: Promise<{ id: string }>;
};

// One document, laid out as the editor will be. Only the layout exists: the
// content is static, nothing can be edited and no control does anything yet.
// Like the Documents screen it awaits the signed-in user before rendering, so
// a rejected session redirects before the first byte. An id with no document
// is a 404.
const DocumentEditorPage: FC<Properties> = async ({ params }) => {
  const [{ fullName, email }, { id }] = await Promise.all([
    getCurrentUser(),
    params,
  ]);
  const document = getEditorDocument(id);

  if (document === null) {
    notFound();
  }

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <AppSidebar
        fullName={fullName}
        email={email}
        signOutAction={userSignOutAction}
      >
        <RecentDocumentsNav activeDocumentId={document.id} />
      </AppSidebar>
      <main className="flex min-w-0 flex-1 flex-col">
        <EditorTopBar document={document} />
        <FormattingToolbar />
        <div className="flex min-h-0 flex-1 justify-center overflow-y-auto px-5 pt-11 pb-10">
          <DocumentBody document={document} />
        </div>
        <EditorStatusBar document={document} />
      </main>
    </div>
  );
};

// The browser tab names the document; an unknown id keeps the app's name.
const generateDocumentEditorMetadata = async ({
  params,
}: Properties): Promise<Metadata> => {
  const { id } = await params;
  const document = getEditorDocument(id);

  return {
    title: document === null ? "Syncpad" : `${document.title} · Syncpad`,
  };
};

export { DocumentEditorPage, generateDocumentEditorMetadata };
