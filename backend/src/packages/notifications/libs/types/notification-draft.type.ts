import { type DocumentRoleValue, type NotificationType } from "@shared/index";

type Type = typeof NotificationType;

// What a producer hands to `record`: the type decides which ids are there
// (the shape check of `notifications`, ADR-0021, decision 6). Ids only: no
// text of a comment, no title and no name.
type NotificationDraft =
  | {
      type: Type["MENTION"];
      actorId: null | string;
      commentId: string;
      documentId: string;
      threadId: string;
    }
  | {
      type: Type["COMMENT_REPLY"];
      actorId: null | string;
      documentId: string;
      threadId: string;
    }
  | {
      type: Type["DOCUMENT_ACCESS"];
      actorId: null | string;
      documentId: string;
      role: DocumentRoleValue;
    }
  | {
      type: Type["SPACE_ACCESS"];
      actorId: null | string;
      role: DocumentRoleValue;
      spaceId: string;
    }
  | {
      type: Type["DOCUMENT_RESTORED"];
      actorId: null | string;
      documentId: string;
    };

export { type NotificationDraft };
