"use client";
import {
  documentCommentBodyValidationSchema,
  DocumentCommentLimit,
} from "@shared/index";
import { type FC, type KeyboardEvent, useState } from "react";
import { type CommentMutationResult } from "../../hooks/use-document-comments.hook";
import { type DocumentCommentsContext } from "./document-comments-provider";
import { getCommentFailureMessage } from "./get-comment-failure-message.helper";
import { Button, Textarea } from "~/libs/components/ui/ui";

type Properties = {
  comments: Pick<
    DocumentCommentsContext,
    "clearRequestId" | "drafts" | "getRequestId" | "setDraft"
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
  onSubmit: (body: string, requestId: string) => Promise<CommentMutationResult>;
  // Called with the sent text once the server has answered.
  onSent?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
  autoFocus?: boolean | undefined;
};

// A text box for a comment: a new thread's, a reply or an edit. The text
// lives in the provider (`drafts`), so closing the panel loses nothing, and
// is part of the "Leave site?" guard until it is sent. While a call is out
// the field is `aria-disabled` and read-only (not `disabled`: focus stays),
// and a click or Mod-Enter is ignored. Success is shown only after the
// server's answer. After a call whose outcome is unknown ("Try again"), the
// same request id is sent again, so it makes at most one comment.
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
  const { drafts, setDraft, getRequestId, clearRequestId } = comments;
  const text = drafts[draftKey]?.text ?? base;
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<null | {
    isUnknown: boolean;
    message: string;
  }>(null);
  const inputId = `comment-field-${draftKey}`;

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

    const result = await onSubmit(
      body.data,
      hasRequestId ? getRequestId(draftKey) : "",
    );

    setIsPending(false);

    if (result.status === "dropped") {
      return;
    }

    if (result.status === "error") {
      if (result.reason === "operation-conflict") {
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
    onSent?.();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        id={inputId}
        aria-label={label}
        aria-disabled={isPending}
        aria-invalid={error !== null}
        aria-describedby={error === null ? undefined : `${inputId}-error`}
        readOnly={isPending}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={text}
        rows={2}
        maxLength={DocumentCommentLimit.BODY_MAX_CODE_POINTS * 2}
        className="min-h-[56px] resize-none text-[13px] whitespace-pre-wrap md:text-[13px]"
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          setError(null);
          setDraft(draftKey, { text: event.target.value, base });
        }}
      />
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
