import { type DocumentCommentMentionDto } from "@shared/index";
import { type FC, Fragment } from "react";
import { getCommentBodySegments } from "../../helpers/comment-mentions.helper";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  body: string;
  mentions: readonly DocumentCommentMentionDto[];
  // The signed-in user: a mention of them is drawn stronger.
  userId: string;
};

// A comment's text: plain, never parsed (no HTML, no markdown), with the
// mentioned text marked by the ranges the answer carries (ADR-0021,
// decision 5: the server does not compare the text with a name, so the
// drawing follows the ranges). A screen reader reads the text whole; the
// marks are a look. A mention of the signed-in user is yellow and bold, the
// others blue; forced colours use the system's `Mark` / `MarkText`, as the
// search snippet does.
const CommentBody: FC<Properties> = ({ body, mentions, userId }) => {
  return (
    <p
      data-slot="comment-body"
      className="text-[13px] break-words whitespace-pre-wrap"
    >
      {getCommentBodySegments(body, mentions).map((segment, index) => {
        if (segment.userId === null) {
          return <Fragment key={index}>{segment.text}</Fragment>;
        }

        const isSelf = segment.userId === userId;

        return (
          <mark
            key={index}
            data-mention={isSelf ? "self" : "other"}
            className={cn(
              "rounded-[2px] px-0.5 text-foreground forced-colors:bg-[Mark] forced-colors:text-[MarkText] forced-colors:[forced-color-adjust:none]",
              isSelf
                ? "bg-highlight-yellow font-semibold"
                : "bg-highlight-blue",
            )}
          >
            {segment.text}
          </mark>
        );
      })}
    </p>
  );
};

export { CommentBody };
