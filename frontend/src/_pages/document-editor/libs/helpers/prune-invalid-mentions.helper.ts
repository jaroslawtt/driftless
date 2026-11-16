import { DocumentCommentLimit } from "@shared/index";
import { type CommentDraftMention } from "./comment-mentions.helper";
import { getMentionRetryDelay } from "./get-mention-retry-delay.helper";
import { documentCommentsMentionableAction } from "~/packages/document-comments/document-comments";

type PruneResult =
  | {
      status: "done";
      mentions: readonly CommentDraftMention[];
      removed: number;
    }
  // Who may be mentioned could not be read: nothing is dropped.
  | { status: "failed" };

const wait = async (milliseconds: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
};

// The name a mention shows, without its "@", cut to what `q` may hold.
const getMentionName = (text: string, mention: CommentDraftMention): string => {
  const shown = text.slice(mention.start, mention.end);

  return Array.from(shown.startsWith("@") ? shown.slice(1) : shown)
    .slice(0, DocumentCommentLimit.MENTIONABLE_QUERY_MAX_CODE_POINTS)
    .join("");
};

/**
 * The 422 `invalid-mention` names nobody (ADR-0021, decision 5: "no such
 * person" and "no access" must not be told apart), so the page asks again who
 * may be mentioned. One search per person mentioned, by the name written in
 * the text (`mentionable` finds a name by its start, and shows ten at most,
 * so an empty search would miss most of a big document); a person who is not
 * in the answer loses every mention. The caller is always valid: they are
 * commenting, and `mentionable` leaves them out. A 429 is waited out once;
 * any other failure leaves the mentions as they are (`failed`), so the text
 * and the mentions are never lost to a check that did not run.
 */
const pruneInvalidMentions = async ({
  documentId,
  mentions,
  text,
  userId,
}: {
  documentId: string;
  mentions: readonly CommentDraftMention[];
  text: string;
  userId: string;
}): Promise<PruneResult> => {
  const valid = new Set<string>([userId]);
  const checked = new Set<string>([userId]);

  for (const mention of mentions) {
    if (checked.has(mention.userId)) {
      continue;
    }

    checked.add(mention.userId);

    const name = getMentionName(text, mention);

    // No name to search by: nothing can vouch for the person.
    if (name === "") {
      continue;
    }

    let result = await documentCommentsMentionableAction(documentId, name);

    if (result.status === "error" && result.reason === "rate-limited") {
      await wait(getMentionRetryDelay(result.retryAfterSeconds));
      result = await documentCommentsMentionableAction(documentId, name);
    }

    if (result.status === "error") {
      return { status: "failed" };
    }

    if (result.data.items.some((item) => item.id === mention.userId)) {
      valid.add(mention.userId);
    }
  }

  const kept = mentions.filter((mention) => valid.has(mention.userId));

  return {
    status: "done",
    mentions: kept,
    removed: mentions.length - kept.length,
  };
};

export { pruneInvalidMentions };
