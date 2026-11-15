"use client";
import { type DocumentAccessValue } from "@shared/index";
import { type Editor } from "@tiptap/react";
import {
  createContext,
  type FC,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getCommentAnchor } from "../../helpers/get-comment-anchor.helper";
import { useDocumentComments } from "../../hooks/hooks";
import { useDocumentSave } from "../document-save-provider/document-save-provider";

// A connection that ended for good: the document is gone, trashed, the
// session is another's or access was taken away. The comments panel goes
// with it, and with it everything it loaded and every unsent text.
const UNAVAILABLE_STATUSES: ReadonlySet<string> = new Set([
  "access-revoked",
  "deleted",
  "session-changed",
  "signed-out",
  "trashed",
]);

// The thread being started: where it is anchored and what the author saw.
type NewThread = {
  anchor: { start: string; end: string };
  quote: string;
};

// A text typed and not sent yet. `base` is what the field started from (an
// edit starts from the comment's own text), so a field left as it began is
// no unsent text.
type CommentDraft = { text: string; base: string };

type DocumentCommentsContext = ReturnType<typeof useDocumentComments> & {
  documentId: string;
  userId: string;
  access: DocumentAccessValue;
  isOpen: boolean;
  // Bumped each time the panel is opened by the button or the shortcut: the
  // panel puts focus in itself then.
  openRequest: number;
  editor: Editor | null;
  newThread: NewThread | null;
  drafts: Readonly<Record<string, CommentDraft>>;
  // The thread a write just made or changed, which takes focus once drawn.
  focusThreadId: null | string;
  setFocusThreadId: (threadId: null | string) => void;
  // The page's generation (null until the first ticket named it).
  getGeneration: () => null | string;
  setEditor: (editor: Editor | null) => void;
  // The button and the shortcut: opens the panel and, when the editor has a
  // selection to comment on, starts a thread on it.
  startThread: () => void;
  discardNewThread: () => void;
  setOpen: (isOpen: boolean) => void;
  setDraft: (key: string, draft: CommentDraft | null) => void;
  // The request id of a send: made with the draft, kept until the send is
  // answered for good, so "Try again" after an unknown outcome repeats the
  // same request instead of making a second comment.
  getRequestId: (key: string) => string;
  clearRequestId: (key: string) => void;
};

const CommentsContext = createContext<DocumentCommentsContext | null>(null);

const withoutDraft = (
  drafts: Readonly<Record<string, CommentDraft>>,
  key: string,
): Record<string, CommentDraft> => {
  return Object.fromEntries(
    Object.entries(drafts).filter(([held]) => held !== key),
  );
};

const hasUnsentText = (
  drafts: Readonly<Record<string, CommentDraft>>,
): boolean => {
  return Object.values(drafts).some(
    ({ text, base }) => text.trim() !== "" && text.trim() !== base.trim(),
  );
};

type Properties = {
  // A document in Trash has no connection and no comments panel.
  isDisabled?: boolean;
  children: ReactNode;
};

/**
 * The comments of the open document (ADR-0019; ticket comments/04): the
 * threads, the panel's open state, the thread being started and every text
 * typed and not sent, shared by the top bar's Comment button and the panel
 * beside the text. Only a stored document has comments, and only while its
 * connection has not ended for good (sign-out, another user, access
 * revoked, Trash): then the context is null, everything loaded is dropped
 * and an answer still out lands nowhere. It sits in the page's provider,
 * which is keyed by document, user and role, so another of them starts
 * with nothing. The component stays in the tree whatever the state, so the
 * editor below it is never remounted by a status change.
 */
const DocumentCommentsProvider: FC<Properties> = ({
  isDisabled = false,
  children,
}) => {
  const {
    access,
    document,
    user,
    collaboration,
    subscribeToComments,
    getGeneration,
    setHasUnsentCommentText,
  } = useDocumentSave();
  const isEnabled =
    !isDisabled &&
    document !== null &&
    !(collaboration !== null && UNAVAILABLE_STATUSES.has(collaboration.status));
  const documentId = document?.id ?? "";
  const comments = useDocumentComments({
    documentId,
    isEnabled,
    subscribeToComments,
  });
  const [isOpen, setIsOpen] = useState(false);
  const [openRequest, setOpenRequest] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [newThread, setNewThread] = useState<NewThread | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CommentDraft>>({});
  const [focusThreadId, setFocusThreadId] = useState<null | string>(null);
  const [wasEnabled, setWasEnabled] = useState(isEnabled);
  const requestIds = useRef(new Map<string, string>());
  const { open: openComments, close: closeComments } = comments;
  const editorRef = useRef(editor);
  const isOpenRef = useRef(isOpen);

  // Disabled: the panel closes and every text typed is gone with it.
  if (wasEnabled !== isEnabled) {
    setWasEnabled(isEnabled);

    if (!isEnabled) {
      setIsOpen(false);
      setNewThread(null);
      setDrafts({});
      setFocusThreadId(null);
    }
  }

  useEffect(() => {
    editorRef.current = editor;
    isOpenRef.current = isOpen;
  }, [editor, isOpen]);

  useEffect(() => {
    if (!isEnabled) {
      requestIds.current.clear();
    }
  }, [isEnabled]);

  const setOpen = useCallback(
    (next: boolean): void => {
      if (next === isOpenRef.current) {
        return;
      }

      isOpenRef.current = next;
      setIsOpen(next);

      if (next) {
        openComments();
      } else {
        closeComments();
      }
    },
    [openComments, closeComments],
  );

  const startThread = useCallback((): void => {
    const current = editorRef.current;
    const made = current === null ? null : getCommentAnchor(current);

    if (made !== null) {
      setNewThread((held) => {
        if (
          held !== null &&
          held.anchor.start === made.anchor.start &&
          held.anchor.end === made.anchor.end
        ) {
          return held;
        }

        // Another selection is another request.
        requestIds.current.delete("new");

        return made;
      });
    }

    setOpenRequest((value) => value + 1);
    setOpen(true);
  }, [setOpen]);

  const discardNewThread = useCallback((): void => {
    setNewThread(null);
    requestIds.current.delete("new");
    setDrafts((held) => withoutDraft(held, "new"));
  }, []);

  const setDraft = useCallback(
    (key: string, draft: CommentDraft | null): void => {
      setDrafts((held) => {
        if (draft === null) {
          return withoutDraft(held, key);
        }

        return { ...held, [key]: draft };
      });
    },
    [],
  );

  const getRequestId = useCallback((key: string): string => {
    const held = requestIds.current.get(key);

    if (held !== undefined) {
      return held;
    }

    const made = crypto.randomUUID();

    requestIds.current.set(key, made);

    return made;
  }, []);

  const clearRequestId = useCallback((key: string): void => {
    requestIds.current.delete(key);
  }, []);

  // Closing the tab asks while any field holds text nobody sent.
  const isGuarded = hasUnsentText(drafts);

  useEffect(() => {
    setHasUnsentCommentText(isGuarded);
  }, [isGuarded, setHasUnsentCommentText]);

  useEffect(() => {
    return (): void => {
      setHasUnsentCommentText(false);
    };
  }, [setHasUnsentCommentText]);

  // Mod-Alt-M, for every role: a viewer comments too. `code`, not `key`:
  // Alt-M types "µ" on a Mac.
  useEffect(() => {
    if (!isEnabled) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.code === "KeyM" &&
        event.altKey &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey
      ) {
        event.preventDefault();
        startThread();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return (): void => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isEnabled, startThread]);

  const value = useMemo((): DocumentCommentsContext | null => {
    return isEnabled
      ? {
          ...comments,
          documentId,
          userId: user.id,
          access,
          isOpen,
          openRequest,
          editor,
          newThread,
          drafts,
          focusThreadId,
          setFocusThreadId,
          getGeneration,
          setEditor,
          startThread,
          discardNewThread,
          setOpen,
          setDraft,
          getRequestId,
          clearRequestId,
        }
      : null;
  }, [
    isEnabled,
    comments,
    documentId,
    user.id,
    access,
    isOpen,
    openRequest,
    editor,
    newThread,
    drafts,
    focusThreadId,
    getGeneration,
    startThread,
    discardNewThread,
    setOpen,
    setDraft,
    getRequestId,
    clearRequestId,
  ]);

  return <CommentsContext value={value}>{children}</CommentsContext>;
};

// null outside a stored document's comments (a draft, Trash, an ended
// connection): the Comment button and the panel draw nothing then.
const useDocumentCommentsContext = (): DocumentCommentsContext | null => {
  return use(CommentsContext);
};

// The workspace hands the provider its editor (null before it exists) so
// the button and the shortcut can read the selection.
const useRegisterCommentsEditor = (editor: Editor | null): void => {
  const context = useDocumentCommentsContext();
  const setEditor = context?.setEditor;

  useEffect(() => {
    if (setEditor === undefined) {
      return;
    }

    setEditor(editor);

    return (): void => {
      setEditor(null);
    };
  }, [editor, setEditor]);
};

export {
  type CommentDraft,
  type DocumentCommentsContext,
  DocumentCommentsProvider,
  useDocumentCommentsContext,
  useRegisterCommentsEditor,
};
