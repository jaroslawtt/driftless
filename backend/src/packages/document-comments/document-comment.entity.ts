import {
  type DocumentCommentDto,
  type DocumentCommentThreadDetailDto,
  type DocumentCommentThreadSummaryDto,
} from "@shared/index";
import {
  type CommentWithAuthor,
  type ThreadWithPeople,
} from "./libs/types/types";

type Constructor = {
  thread: ThreadWithPeople;
  // The count and the first comment come from the list queries; the whole
  // thread brings `comments`.
  commentCount: number;
  firstComment: CommentWithAuthor;
  comments?: CommentWithAuthor[];
};

const toCommentDto = ({
  author,
  comment,
  mentions,
}: CommentWithAuthor): DocumentCommentDto => ({
  id: comment.id,
  author,
  body: comment.body,
  createdAt: comment.createdAt.toISOString(),
  editedAt: comment.editedAt?.toISOString() ?? null,
  mentions,
});

class DocumentCommentThreadEntity {
  private readonly value: Constructor;

  private constructor(value: Constructor) {
    this.value = value;
  }

  public static initialize(value: Constructor): DocumentCommentThreadEntity {
    return new DocumentCommentThreadEntity(value);
  }

  public toSummary(): DocumentCommentThreadSummaryDto {
    const { commentCount, firstComment, thread: row } = this.value;
    const { thread } = row;

    return {
      id: thread.id,
      generation: thread.generation,
      anchor: {
        start: Buffer.from(thread.anchorStart).toString("base64"),
        end: Buffer.from(thread.anchorEnd).toString("base64"),
      },
      quote: thread.quote,
      status: thread.status,
      author: row.author,
      version: thread.version,
      createdAt: thread.createdAt.toISOString(),
      updatedAt: thread.updatedAt.toISOString(),
      resolvedAt: thread.resolvedAt?.toISOString() ?? null,
      resolvedBy: row.resolver,
      commentCount,
      firstComment: toCommentDto(firstComment),
    };
  }

  public toDetail(): DocumentCommentThreadDetailDto {
    const comments = (this.value.comments ?? [this.value.firstComment]).map(
      toCommentDto,
    );

    return { ...this.toSummary(), comments };
  }
}

export { DocumentCommentThreadEntity };
