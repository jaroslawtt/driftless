"use client";
import { DocumentAccess } from "@shared/index";
import {
  createContext,
  type Dispatch,
  type FC,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { readDocumentPublication } from "../../helpers/helpers";
import { type DocumentPublicationState } from "../../types/types";
import { useDocumentSave } from "../document-save-provider/document-save-provider";

type DocumentPublication = {
  state: DocumentPublicationState;
  setState: Dispatch<SetStateAction<DocumentPublicationState>>;
};

const UNKNOWN: DocumentPublicationState = { status: "unknown" };

// Outside a provider (the offline pages, a component's own test) there is
// no Publish to web, and nothing to keep in sync.
const DocumentPublicationContext = createContext<DocumentPublication>({
  state: { status: "unavailable" },
  setState: () => undefined,
});

type Properties = {
  // What the page read on the server; left out where there is no stored
  // document yet (a new document): read here once its first edit created it.
  initial?: DocumentPublicationState;
  children: ReactNode;
};

// The owner's web publication for the whole editor page (ADR-0029), so the
// top bar's Publish to web button is drawn with the page, not after a read
// of its own, and the options menu's Move to Trash can say the page went
// with it. Inside DocumentSaveProvider: a new document's id comes from it.
//
// A page drawn again on the server (router.refresh: Restore, Move to…, a
// role change) brings a new `initial`, which replaces what the page knew:
// it is the server's answer read after any change made here.
const DocumentPublicationProvider: FC<Properties> = ({
  initial = UNKNOWN,
  children,
}) => {
  const { access, document } = useDocumentSave();
  const [state, setState] = useState(initial);
  const [read, setRead] = useState(initial);
  const documentId = document?.id ?? null;

  if (read !== initial) {
    setRead(initial);
    setState(initial);
  }

  useEffect(() => {
    if (
      state.status !== "unknown" ||
      documentId === null ||
      access !== DocumentAccess.OWNER
    ) {
      return;
    }

    let isCurrent = true;
    const load = async (): Promise<void> => {
      let next: DocumentPublicationState = { status: "unavailable" };

      try {
        const result = await readDocumentPublication(documentId);

        if (result.status === "ready") {
          next = result;
        }
      } catch {
        // Unreadable: no Publish to web, as for a failed read on the server.
      }

      if (isCurrent) {
        setState(next);
      }
    };

    void load();

    return (): void => {
      isCurrent = false;
    };
  }, [state.status, documentId, access]);

  const value = useMemo(() => ({ state, setState }), [state]);

  return (
    <DocumentPublicationContext value={value}>
      {children}
    </DocumentPublicationContext>
  );
};

const useDocumentPublication = (): DocumentPublication => {
  return useContext(DocumentPublicationContext);
};

export { DocumentPublicationProvider, useDocumentPublication };
