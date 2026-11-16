"use client";
import {
  documentCommentBodyValidationSchema,
  DocumentCommentLimit,
  type DocumentCommentMentionDto,
} from "@shared/index";
import {
  type ChangeEvent,
  type FC,
  type KeyboardEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  applyMentionTextChange,
  type CommentDraftMention,
  getMentionTrigger,
  insertMention,
  type MentionCandidate,
  toCommentRequestMentions,
} from "../../helpers/comment-mentions.helper";
import { pruneInvalidMentions } from "../../helpers/prune-invalid-mentions.helper";
import { type CommentMutationResult } from "../../hooks/use-document-comments.hook";
import { useMentionCandidates } from "../../hooks/use-mention-candidates.hook";
import { CommentMentionList } from "./comment-mention-list";
import { type DocumentCommentsContext } from "./document-comments-provider";
import { getCommentFailureMessage } from "./get-comment-failure-message.helper";
import {
  Button,
  Popover,
  PopoverAnchor,
  Textarea,
} from "~/libs/components/ui/ui";

type Properties = {
  comments: Pick<
    DocumentCommentsContext,
    | "clearRequestId"
    | "documentId"
    | "drafts"
    | "getRequestId"
    | "setDraft"
    | "userId"
  >;
  // Names the draft: "new", "reply:<threadId>" or "edit:<commentId>".
  draftKey: string;
  // The field's accessible name.
  label: string;
  submitLabel: string;
  pendingLabel: string;
  placeholder?: string | undefined;
  // The text a field starts from (an edit starts from the comment).
  base?: string | undefined;
  // Whether the send carries a request id (a new thread and a reply do: a
  // repeat after an unknown outcome must not make a second comment).
  hasRequestId: boolean;
  // `mentions` are the ranges in code points of `body` (ADR-0021, decision
  // 5). They are sent every time, an edit's too: an edit without them wipes
  // the comment's stored ones.
  onSubmit: (
    body: string,
    requestId: string,
    mentions: DocumentCommentMentionDto[],
  ) => Promise<CommentMutationResult>;
  // Called once the server has answered, with how many mentions the page had
  // to drop to get the comment accepted.
  onSent?: ((removedMentions: number) => void) | undefined;
  onCancel?: (() => void) | undefined;
  autoFocus?: boolean | undefined;
};

const NO_MENTIONS: readonly CommentDraftMention[] = [];

const getResultsLabel = (count: number): string => {
  if (count === 0) {
    return "No one found";
  }

  return count === 1 ? "1 person found" : `${String(count)} people found`;
};

// A text box for a comment: a new thread's, a reply or an edit. The text
// lives in the provider (`drafts`), so closing the panel loses nothing, and
// is part of the "Leave site?" guard until it is sent. While a call is out
// the field is `aria-disabled` and read-only (not `disabled`: focus stays),
// and a click or Mod-Enter is ignored. Success is shown only after the
// server's answer. After a call whose outcome is unknown ("Try again"), the
// same request id is sent again, so it makes at most one comment.
//
// "@" at the start of a word opens the list of people who may be mentioned
// (ADR-0021, decision 5; ticket notifications/06) — the editor's "/" menu
// pattern: the field keeps focus and its textbox role and gets
// `aria-controls`, `aria-autocomplete` and `aria-activedescendant` while the
// list is open; the arrows move the choice, Enter chooses it, Escape closes
// the list and keeps the typed text; a polite line says how many were
// found. A choice writes `@Full Name ` and keeps a mention over the name,
// in the draft next to the text. A change inside a mention, or one that
// joins a word to it, drops that mention: "@name" typed without a choice is
// only text. After a 422 `invalid-mention` the page asks who may be
// mentioned again, drops the mentions of those who are not there and sends
// once more, the text untouched.
const CommentField: FC<Properties> = ({
  comments,
  draftKey,
  label,
  submitLabel,
  pendingLabel,
  placeholder,
  base = "",
  hasRequestId,
  onSubmit,
  onSent,
  onCancel,
  autoFocus = false,
}) => {
  const { documentId, userId, drafts, setDraft, getRequestId, clearRequestId } =
    comments;
  const text = drafts[draftKey]?.text ?? base;
  const mentions = drafts[draftKey]?.mentions ?? NO_MENTIONS;
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<null | {
    isUnknown: boolean;
    message: string;
  }>(null);
  const [caret, setCaret] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  // The "@" whose list was closed with Escape or a click away: it stays
  // closed until the caret leaves that word.
  const [dismissedStart, setDismissedStart] = useState<null | number>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<null | number>(null);
  const isMounted = useRef(true);
  const inputId = `comment-field-${draftKey}`;
  const listboxId = useId();
  const trigger = isPending ? null : getMentionTrigger(text, caret, mentions);
  const isListOpen = trigger !== null && trigger.start !== dismissedStart;
  const candidates = useMentionCandidates({
    documentId,
    query: trigger?.query ?? "",
    isOpen: isListOpen,
  });
  const items = candidates.status === "ready" ? candidates.items : [];
  const activeItem = items[Math.min(activeIndex, items.length - 1)];
  const getOptionId = (candidate: MentionCandidate): string => {
    return `${listboxId}-${candidate.id}`;
  };

  useEffect(() => {
    isMounted.current = true;

    return (): void => {
      isMounted.current = false;
    };
  }, []);

  // The caret after a chosen mention is set once the text has been drawn.
  useEffect(() => {
    if (pendingCaret.current !== null) {
      textareaRef.current?.setSelectionRange(
        pendingCaret.current,
        pendingCaret.current,
      );
      pendingCaret.current = null;
    }
  });

  const moveCaret = (
    nextText: string,
    nextCaret: number,
    nextMentions: readonly CommentDraftMention[],
  ): void => {
    setCaret(nextCaret);

    if (getMentionTrigger(nextText, nextCaret, nextMentions) === null) {
      setDismissedStart(null);
    }
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>): void => {
    const next = event.target.value;
    const nextCaret = event.target.selectionStart;
    const nextMentions = applyMentionTextChange(
      text,
      next,
      mentions,
      nextCaret,
    );

    setError(null);
    setActiveIndex(0);
    setDraft(draftKey, { text: next, base, mentions: nextMentions });
    moveCaret(next, nextCaret, nextMentions);
  };

  const handleSelect = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
    moveCaret(text, event.currentTarget.selectionStart, mentions);
  };

  const choose = (candidate: MentionCandidate): void => {
    if (trigger === null) {
      return;
    }

    const next = insertMention(text, mentions, trigger, caret, candidate);

    pendingCaret.current = next.caret;
    setError(null);
    setActiveIndex(0);
    setDismissedStart(null);
    setCaret(next.caret);
    setDraft(draftKey, { text: next.text, base, mentions: next.mentions });
    textareaRef.current?.focus();
  };

  const send = async (
    body: string,
    current: readonly CommentDraftMention[],
  ): Promise<CommentMutationResult> => {
    return await onSubmit(
      body,
      hasRequestId ? getRequestId(draftKey) : "",
      toCommentRequestMentions(text, current).mentions,
    );
  };

  const handleSubmit = async (): Promise<void> => {
    if (isPending) {
      return;
    }

    const body = documentCommentBodyValidationSchema.safeParse(text);

    if (!body.success) {
      setError({
        isUnknown: false,
        message: body.error.issues[0]?.message ?? "Write a comment first.",
      });

      return;
    }

    setError(null);
    setIsPending(true);

    let result = await send(body.data, mentions);
    let removed = 0;

    if (
      result.status === "error" &&
      result.reason === "invalid-mention" &&
      isMounted.current
    ) {
      // Refused whole, nothing stored: another body is another request.
      clearRequestId(draftKey);

      const pruned = await pruneInvalidMentions({
        documentId,
        mentions,
        text,
        userId,
      });

      if (isMounted.current && pruned.status === "done" && pruned.removed > 0) {
        removed = pruned.removed;
        setDraft(draftKey, { text, base, mentions: pruned.mentions });
        result = await send(body.data, pruned.mentions);
      }
    }

    if (isMounted.current) {
      setIsPending(false);
    }

    if (result.status === "dropped") {
      return;
    }

    if (result.status === "error") {
      if (
        result.reason === "operation-conflict" ||
        result.reason === "invalid-mention"
      ) {
        clearRequestId(draftKey);
      }

      setError({
        isUnknown: result.reason === "unreachable",
        message: getCommentFailureMessage(result.reason, result.message),
      });

      return;
    }

    clearRequestId(draftKey);
    setDraft(draftKey, null);
    onSent?.(removed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void handleSubmit();

      return;
    }

    if (!isListOpen || trigger === null) {
      return;
    }

    if (event.key === "Escape") {
      // The list closes, the text stays; the thread's own Escape (back to
      // the text) and the sheet's close wait for the next press.
      event.preventDefault();
      setDismissedStart(trigger.start);

      return;
    }

    if (items.length === 0 || event.nativeEvent.isComposing) {
      return;
    }

    const current = Math.min(activeIndex, items.length - 1);

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(
        (current + (event.key === "ArrowDown" ? 1 : items.length - 1)) %
          items.length,
      );
    } else if (event.key === "Enter" && !event.shiftKey && activeItem) {
      event.preventDefault();
      choose(activeItem);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <Popover
        open={isListOpen}
        onOpenChange={(open) => {
          // Escape, a click outside the field and the list, or focus moving
          // elsewhere: the list closes, the "@word" stays as text.
          if (!open && trigger !== null) {
            setDismissedStart(trigger.start);
          }
        }}
      >
        <PopoverAnchor asChild>
          <div data-mention-field="">
            <Textarea
              ref={textareaRef}
              id={inputId}
              aria-label={label}
              aria-disabled={isPending}
              aria-invalid={error !== null}
              aria-describedby={error === null ? undefined : `${inputId}-error`}
              aria-controls={isListOpen ? listboxId : undefined}
              aria-autocomplete={isListOpen ? "list" : undefined}
              aria-activedescendant={
                isListOpen && activeItem !== undefined
                  ? getOptionId(activeItem)
                  : undefined
              }
              readOnly={isPending}
              autoFocus={autoFocus}
              placeholder={placeholder}
              value={text}
              rows={2}
              maxLength={DocumentCommentLimit.BODY_MAX_CODE_POINTS * 2}
              className="min-h-[56px] resize-none text-[13px] whitespace-pre-wrap md:text-[13px]"
              onKeyDown={handleKeyDown}
              onChange={handleChange}
              onSelect={handleSelect}
            />
          </div>
        </PopoverAnchor>
        {isListOpen && (
          <CommentMentionList
            listboxId={listboxId}
            candidates={candidates}
            activeIndex={Math.min(activeIndex, Math.max(items.length - 1, 0))}
            getOptionId={getOptionId}
            onActivate={setActiveIndex}
            onChoose={choose}
          />
        )}
      </Popover>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {isListOpen && candidates.status === "ready"
          ? getResultsLabel(items.length)
          : ""}
      </p>
      <p
        id={`${inputId}-error`}
        role="alert"
        className="text-[12.5px] text-destructive empty:hidden"
      >
        {error?.message}
      </p>
      <div className="flex items-center justify-end gap-2">
        {onCancel !== undefined && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-disabled={isPending}
            onClick={() => {
              if (!isPending) {
                onCancel();
              }
            }}
          >
            Cancel
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          aria-disabled={isPending}
          onClick={() => {
            void handleSubmit();
          }}
        >
          {isPending
            ? pendingLabel
            : error?.isUnknown === true
              ? "Try again"
              : submitLabel}
        </Button>
      </div>
    </div>
  );
};

export { CommentField };
