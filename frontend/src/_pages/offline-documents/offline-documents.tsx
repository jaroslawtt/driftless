"use client";
import { type FC, type ReactNode, useEffect, useMemo, useState } from "react";
import { OfflineDocumentTile } from "./libs/components/offline-document-tile";
import { getOfflineListItems } from "./libs/helpers/helpers";
import { LocalChangesProvider } from "~/_pages/documents/libs/components/local-changes-provider/local-changes-provider";
import {
  DOCUMENT_EDITED_GROUP_LABELS,
  DOCUMENT_EDITED_GROUPS,
} from "~/_pages/documents/libs/constants/constants";
import { type DocumentListItem } from "~/_pages/documents/libs/types/types";
import { AvatarTone } from "~/libs/enums/enums";
import { getNameParts } from "~/libs/helpers/helpers";
import {
  listOfflineSnapshots,
  readOfflineSessionUser,
} from "~/libs/packages/offline-snapshots/offline-snapshots";

type OfflineDocumentsState =
  | { status: "loading" }
  | { status: "expired" }
  | { status: "none" }
  | { status: "found"; userId: string; items: DocumentListItem[] };

const NOT_AVAILABLE = "Not available offline";

const Message: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="max-w-sm text-sm text-foreground-600">{children}</p>
    </main>
  );
};

const DisabledControl: FC<{ children: ReactNode }> = ({ children }) => {
  return (
    <button
      type="button"
      aria-disabled="true"
      title={NOT_AVAILABLE}
      className="inline-flex h-8 items-center rounded-md border px-3 text-sm text-foreground-400"
    >
      {children}
    </button>
  );
};

// The Documents screen with no network (ADR-0023, decision 6; ticket
// offline-first/04). The service worker serves the offline shell on `/`; the
// shell hands the view over after mount, so the first render is the shell's
// own whatever IndexedDB holds. The cards come from the snapshots of the
// documents opened on this device (heads only), the session marker says
// whose. Everything that needs the server is drawn but `aria-disabled`; the
// links are plain anchors, so opening a document is a full load that the
// worker answers with the shell, which opens ticket 05's view. When the
// network returns the page reloads, and the server's screen replaces this one.
const OfflineDocuments: FC = () => {
  const [state, setState] = useState<OfflineDocumentsState>({
    status: "loading",
  });

  useEffect(() => {
    let isCancelled = false;

    const load = async (): Promise<OfflineDocumentsState> => {
      const session = await readOfflineSessionUser();

      if (session.status === "expired") {
        return { status: "expired" };
      }

      if (session.status === "missing") {
        return { status: "none" };
      }

      const snapshots = await listOfflineSnapshots(session.userId);

      return {
        status: "found",
        userId: session.userId,
        items: getOfflineListItems(snapshots ?? [], new Date()),
      };
    };

    void load().then((next) => {
      if (!isCancelled) {
        setState(next);
      }
    });

    return (): void => {
      isCancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleOnline = (): void => {
      window.location.reload();
    };

    window.addEventListener("online", handleOnline);

    return (): void => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const groups = useMemo(() => {
    if (state.status !== "found") {
      return [];
    }

    return DOCUMENT_EDITED_GROUPS.map((group) => ({
      group,
      items: state.items.filter((item) => item.editedGroup === group),
    })).filter(({ items }) => items.length > 0);
  }, [state]);

  if (state.status === "loading") {
    return <main aria-busy="true" className="min-h-dvh" />;
  }

  if (state.status === "expired") {
    return (
      <Message title="Sign in to continue">
        Your session ended. Sign in again when you are back online.
      </Message>
    );
  }

  if (state.status === "none" || state.items.length === 0) {
    return (
      <Message title="Open the app online once to use it offline">
        Documents you open while connected are saved on this device and show up
        here.
      </Message>
    );
  }

  const { userId, items } = state;

  return (
    <LocalChangesProvider userId={userId}>
      <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 p-6">
        <p
          role="status"
          className="rounded-md border bg-muted px-3 py-2 text-sm text-foreground-700"
        >
          Offline — showing documents saved on this device
        </p>
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">All documents</h1>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {items.length === 1 ? "1 document" : `${items.length} documents`}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <DisabledControl>Search</DisabledControl>
            <DisabledControl>Filter</DisabledControl>
            <DisabledControl>Sort</DisabledControl>
            <DisabledControl>Archive</DisabledControl>
            <DisabledControl>Trash</DisabledControl>
            <DisabledControl>New document</DisabledControl>
          </div>
        </header>
        {groups.map(({ group, items: groupItems }) => (
          <section key={group} aria-labelledby={`offline-${group}`}>
            <h2
              id={`offline-${group}`}
              className="mb-3 text-sm font-medium text-foreground-600"
            >
              {DOCUMENT_EDITED_GROUP_LABELS[group]}
            </h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(220px,100%),1fr))] gap-4">
              {groupItems.map((item) => (
                <OfflineDocumentTile
                  key={item.id}
                  document={item}
                  owner={{
                    initials: getNameParts(item.sharing?.ownerFullName ?? "You")
                      .initials,
                    tone: AvatarTone.DARK,
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
      </main>
    </LocalChangesProvider>
  );
};

export { OfflineDocuments };
