"use client";
import {
  createContext,
  type FC,
  type PropsWithChildren,
  use,
  useMemo,
  useState,
} from "react";

type DraftDocument = {
  // The draft's title as typed, null while it is empty.
  heading: string | null;
  setHeading: (heading: string | null) => void;
};

const DraftDocumentContext = createContext<DraftDocument | null>(null);

// The new document's name, shared by the parts of the page that show it: the
// editor sets it as the title is typed, the breadcrumb and the sidebar's
// draft item read it. They sit in different server-rendered parts of the
// page (top bar, sidebar, workspace), so the name is lifted into a context
// around the whole page rather than passed down.
const DraftDocumentProvider: FC<PropsWithChildren> = ({ children }) => {
  const [heading, setHeading] = useState<string | null>(null);
  const value = useMemo(() => ({ heading, setHeading }), [heading]);

  return <DraftDocumentContext value={value}>{children}</DraftDocumentContext>;
};

const useDraftDocument = (): DraftDocument => {
  const draft = use(DraftDocumentContext);

  if (draft === null) {
    throw new Error("useDraftDocument is used outside DraftDocumentProvider");
  }

  return draft;
};

export { DraftDocumentProvider, useDraftDocument };
