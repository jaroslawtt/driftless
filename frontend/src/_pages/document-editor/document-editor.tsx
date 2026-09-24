import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { type FC } from "react";
import {
  DocumentWorkspace,
  DraftDocumentProvider,
  DraftDocumentTitle,
  EditorTopBar,
  NewDocumentWorkspace,
  RecentDocumentsNav,
} from "./libs/components/components";
import { NEW_DOCUMENT } from "./libs/constants/constants";
import { getEditorDocument } from "./libs/helpers/helpers";
import { AppSidebar } from "~/libs/components/components";
import { AppRoute, AvatarTone } from "~/libs/enums/enums";
import { getNameParts, getNewDocumentPath } from "~/libs/helpers/helpers";
import { getCurrentUser } from "~/packages/users/api/api";
import { userSignOutAction } from "~/packages/users/users";

type Properties = {
  params: Promise<{ id: string }>;
};

// One document in the editor. The page itself is a server component; the
// toolbar, the editable text and the word count are one client component,
// DocumentWorkspace. Edits live in the page's memory only: nothing is saved,
// and the top bar and sidebar are still static.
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
        <RecentDocumentsNav current={{ kind: "document", id: document.id }} />
      </AppSidebar>
      <main className="flex min-w-0 flex-1 flex-col">
        <EditorTopBar
          title={document.title}
          isDraft={false}
          savedLabel={document.savedLabel}
          collaborators={document.collaborators}
        />
        <DocumentWorkspace
          title={document.title}
          editedLabel={document.editedLabel}
          createdLabel={document.createdLabel}
          content={document.content}
        />
      </main>
    </div>
  );
};

type NewDocumentProperties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// A blank document, opened by "New document": the same editor on an empty
// title and paragraph, with templates to start from. Nothing is saved, so
// the draft has no document id and lives at its own route; a reload starts
// it again. The signed-in user is the one avatar in the top bar. The draft's
// name is typed in the editor and shown in the top bar and the sidebar, so
// the page sits inside DraftDocumentProvider, which carries it between them.
//
// `?draft=` names this draft (getNewDocumentPath). The provider is keyed by
// it, so "New document" clicked here — a link with another id — remounts the
// draft: title, text and templates start over. The bare route is a draft too.
const NewDocumentEditorPage: FC<NewDocumentProperties> = async ({
  searchParams,
}) => {
  const [{ fullName, email }, { draft }] = await Promise.all([
    getCurrentUser(),
    searchParams,
  ]);
  const { initials, shortName } = getNameParts(fullName);
  const draftId = typeof draft === "string" ? draft : "";
  const draftPath =
    draftId === "" ? AppRoute.NEW_DOCUMENT : getNewDocumentPath(draftId);

  return (
    <DraftDocumentProvider key={draftId}>
      <div className="flex h-svh overflow-hidden bg-background">
        <AppSidebar
          fullName={fullName}
          email={email}
          signOutAction={userSignOutAction}
        >
          <RecentDocumentsNav current={{ kind: "draft", href: draftPath }} />
        </AppSidebar>
        <main className="flex min-w-0 flex-1 flex-col">
          <EditorTopBar
            title={<DraftDocumentTitle />}
            isDraft
            savedLabel={NEW_DOCUMENT.savedLabel}
            collaborators={[
              { name: shortName, initials, tone: AvatarTone.DARK },
            ]}
          />
          <NewDocumentWorkspace />
        </main>
      </div>
    </DraftDocumentProvider>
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

export {
  DocumentEditorPage,
  generateDocumentEditorMetadata,
  NewDocumentEditorPage,
};
