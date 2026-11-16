import { useEffect, useState } from "react";
import { COMMENT_MENTION_RULE } from "../constants/constants";
import { type MentionCandidate } from "../helpers/comment-mentions.helper";
import { getMentionRetryDelay } from "../helpers/get-mention-retry-delay.helper";
import { documentCommentsMentionableAction } from "~/packages/document-comments/document-comments";

type Properties = {
  documentId: string;
  // What was typed after the "@".
  query: string;
  // Nothing is asked while the picker is closed.
  isOpen: boolean;
};

type Answer = {
  documentId: string;
  query: string;
  status: "error" | "ready";
  items: readonly MentionCandidate[];
};

type MentionCandidates =
  | { status: "closed" | "loading" }
  | { status: "error" }
  | { status: "ready"; items: readonly MentionCandidate[] };

/**
 * The people an "@" may name, asked of `mentionable` once the typing paused
 * (`SEARCH_DELAY_MS`; the route allows 120 requests a minute). Only the
 * answer to the query on screen counts: while a newer query waits, the list
 * is `loading` and empty, so Enter never chooses someone from an older
 * query. A 429 is no error: the same query is asked again after the
 * seconds its `Retry-After` names, a few times at most. Leaving the query
 * or closing the picker drops the call still out.
 */
const useMentionCandidates = ({
  documentId,
  query,
  isOpen,
}: Properties): MentionCandidates => {
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    const search = async (): Promise<void> => {
      const result = await documentCommentsMentionableAction(documentId, query);

      if (isCancelled) {
        return;
      }

      if (result.status === "success") {
        setAnswer({
          documentId,
          query,
          status: "ready",
          items: result.data.items,
        });

        return;
      }

      if (
        result.reason === "rate-limited" &&
        attempts < COMMENT_MENTION_RULE.RETRY_ATTEMPTS
      ) {
        attempts += 1;
        timer = setTimeout(() => {
          void search();
        }, getMentionRetryDelay(result.retryAfterSeconds));

        return;
      }

      setAnswer({ documentId, query, status: "error", items: [] });
    };

    timer = setTimeout(() => {
      void search();
    }, COMMENT_MENTION_RULE.SEARCH_DELAY_MS);

    return (): void => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [documentId, query, isOpen]);

  if (!isOpen) {
    return { status: "closed" };
  }

  if (
    answer === null ||
    answer.documentId !== documentId ||
    answer.query !== query
  ) {
    return { status: "loading" };
  }

  return answer.status === "error"
    ? { status: "error" }
    : { status: "ready", items: answer.items };
};

export { type MentionCandidates, useMentionCandidates };
