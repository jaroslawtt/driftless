"use client";
import {
  type DocumentCommentDto,
  DocumentAccess,
  DocumentCommentStatus,
} from "@shared/index";
import { type FC, useState } from "react";
import { type CommentThread } from "../../hooks/use-document-comments.hook";
import { CommentField } from "./comment-field";
import { type DocumentCommentsContext } from "./document-comments-provider";
import { getCommentFailureMessage } from "./get-comment-failure-message.helper";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/libs/components/ui/ui";
import { getRelativeTimeLabel } from "~/libs/helpers/helpers";

const PANEL_HEADING_ID = "document-comments-heading";

type Properties = {
  thread: CommentThread;
  comments: DocumentCommentsContext;
  // Says what happened in the panel's live region.
  announce: (message: string) => void;
};

const getAuthorName = (
  author: DocumentCommentDto["author"],
  userId: string,
): string => {
  if (author === null) {
    return "Deleted user";
  }

  return author.id === userId ? "You" : author.fullName;
};

const getThreadElement = (threadId: string): HTMLElement | null => {
  return document.getElementById(`comment-thread-${threadId}`);
};

// One thread of the panel: the quoted text, the comments, the reply box and
// the actions the user's role allows (ADR-0019, decision 4). The buttons
// follow the rules; a refusal from the server (the role changed since the
// page was drawn) is explained here, in the thread.
const CommentThreadCard: FC<Properties> = ({ thread, comments, announce }) => {
  const { access, userId, drafts, setDraft } = comments;
  const [error, setError] = useState<null | string>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [deleting, setDeleting] = useState<DocumentCommentDto | null>(null);
  const [isExpanding, setIsExpanding] = useState(false);
  const isOwner = access === DocumentAccess.OWNER;
  const isResolved = thread.status === DocumentCommentStatus.RESOLVED;
  const canResolve =
    isOwner || access === DocumentAccess.EDITOR || thread.author?.id === userId;
  const shown = "comments" in thread ? thread.comments : [thread.firstComment];
  const hiddenCount = thread.commentCount - shown.length;
  const first = thread.firstComment;
  const hasReplies = thread.commentCount > 1;

  const canEdit = (comment: DocumentCommentDto): boolean => {
    return comment.author?.id === userId;
  };

  // The first comment is the thread: the owner deletes it; its author only
  // while nobody replied. Any other comment: its author, or the owner.
  const canDelete = (comment: DocumentCommentDto): boolean => {
    if (comment.id === first.id) {
      return isOwner || (comment.author?.id === userId && !hasReplies);
    }

    return isOwner || comment.author?.id === userId;
  };

  const handleResult = (
    result: Awaited<ReturnType<DocumentCommentsContext["setResolved"]>>,
    done: string,
  ): boolean => {
    if (result.status === "dropped") {
      return false;
    }

    if (result.status === "error") {
      setError(getCommentFailureMessage(result.reason, result.message));

      return false;
    }

    setError(null);
    announce(done);

    return true;
  };

  const handleResolve = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setIsBusy(true);
    setError(null);

    const result = await comments.setResolved(thread.id, !isResolved);

    setIsBusy(false);

    if (
      handleResult(result, isResolved ? "Thread reopened." : "Thread resolved.")
    ) {
      // The thread moves to the other tab and this card goes.
      document.getElementById(PANEL_HEADING_ID)?.focus();
    }
  };

  const handleDelete = async (comment: DocumentCommentDto): Promise<void> => {
    if (isBusy) {
      return;
    }

    const isThread = comment.id === first.id;

    setIsBusy(true);
    setError(null);

    const result = await comments.remove(thread.id, comment.id);

    setIsBusy(false);
    setDeleting(null);

    if (
      handleResult(result, isThread ? "Thread deleted." : "Comment deleted.")
    ) {
      (isThread
        ? document.getElementById(PANEL_HEADING_ID)
        : getThreadElement(thread.id)
      )?.focus();
    }
  };

  const handleExpand = async (): Promise<void> => {
    if (isExpanding) {
      return;
    }

    setIsExpanding(true);
    await comments.refreshThread(thread.id);
    setIsExpanding(false);
  };

  return (
    <li className="list-none">
      <article
        id={`comment-thread-${thread.id}`}
        tabIndex={-1}
        aria-label={`Thread on “${thread.quote}”`}
        className="flex flex-col gap-2 rounded-lg border p-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <blockquote className="border-l-2 pl-2 text-[12.5px] break-words text-foreground-600">
          {thread.quote}
        </blockquote>
        <ul className="flex flex-col gap-3">
          {shown.map((comment) => {
            const editKey = `edit:${comment.id}`;
            const isEditing = drafts[editKey] !== undefined;
            const name = getAuthorName(comment.author, userId);

            return (
              <li key={comment.id} className="flex list-none flex-col gap-1">
                <div className="flex items-center gap-1.5 text-[12.5px]">
                  <span className="min-w-0 truncate font-medium">{name}</span>
                  <span className="shrink-0 text-foreground-600">
                    {getRelativeTimeLabel(comment.createdAt, new Date())}
                    {comment.editedAt === null ? "" : " (edited)"}
                  </span>
                  {(canEdit(comment) || canDelete(comment)) && !isEditing && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Options for ${name}'s comment`}
                          className="ml-auto size-6 text-foreground-600"
                        >
                          <span aria-hidden="true">…</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canEdit(comment) && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setError(null);
                              setDraft(editKey, {
                                text: comment.body,
                                base: comment.body,
                              });
                            }}
                          >
                            Edit
                          </DropdownMenuItem>
                        )}
                        {canDelete(comment) && (
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                              setError(null);
                              setDeleting(comment);
                            }}
                          >
                            {comment.id === first.id
                              ? "Delete thread"
                              : "Delete"}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {isEditing ? (
                  <CommentField
                    comments={comments}
                    draftKey={editKey}
                    label="Edit comment"
                    submitLabel="Save"
                    pendingLabel="Saving…"
                    base={comment.body}
                    hasRequestId={false}
                    autoFocus
                    onSubmit={(body) =>
                      comments.edit(thread.id, comment.id, body)
                    }
                    onSent={() => {
                      announce("Comment saved.");
                      getThreadElement(thread.id)?.focus();
                    }}
                    onCancel={() => {
                      setDraft(editKey, null);
                      getThreadElement(thread.id)?.focus();
                    }}
                  />
                ) : (
                  <p className="text-[13px] break-words whitespace-pre-wrap">
                    {comment.body}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {hiddenCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            aria-disabled={isExpanding}
            onClick={() => {
              void handleExpand();
            }}
          >
            {isExpanding
              ? "Loading…"
              : `Show ${hiddenCount} more ${hiddenCount === 1 ? "comment" : "comments"}`}
          </Button>
        )}
        {isResolved ? (
          <p className="text-[12.5px] text-foreground-600">
            Resolved. Reopen the thread to reply.
          </p>
        ) : (
          <CommentField
            comments={comments}
            draftKey={`reply:${thread.id}`}
            label={`Reply to the thread on “${thread.quote}”`}
            placeholder="Reply…"
            submitLabel="Reply"
            pendingLabel="Sending…"
            hasRequestId
            onSubmit={(body, requestId) =>
              comments.reply(thread.id, requestId, body)
            }
            onSent={() => {
              announce("Reply added.");
            }}
          />
        )}
        {canResolve && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            aria-disabled={isBusy}
            onClick={() => {
              void handleResolve();
            }}
          >
            {isResolved ? "Reopen" : "Resolve"}
          </Button>
        )}
        <p role="alert" className="text-[12.5px] text-destructive empty:hidden">
          {error}
        </p>
      </article>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next && !isBusy) {
            setDeleting(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting?.id === first.id
                ? "Delete this thread?"
                : "Delete this comment?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.id === first.id
                ? "The thread and all its replies will be deleted for good."
                : "The comment will be deleted for good."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel aria-disabled={isBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              aria-disabled={isBusy}
              onClick={(event) => {
                // Radix closes an AlertDialog on any action: stay open until
                // the server has answered.
                event.preventDefault();

                if (deleting !== null) {
                  void handleDelete(deleting);
                }
              }}
            >
              {isBusy
                ? "Deleting…"
                : deleting?.id === first.id
                  ? "Delete thread"
                  : "Delete comment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
};

export { CommentThreadCard, PANEL_HEADING_ID };
