import { NotificationType } from "@shared/index";
import { type NotificationRepository } from "../../../notification.repository";
import { type NotificationService } from "../../../notification.service";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
import {
  type DocumentCommentWrite,
  type IDocumentCommentWriteListener,
} from "~/packages/document-comments/document-comments";
import {
  type DocumentAccessGrant,
  type IDocumentAccessGrantListener,
} from "~/packages/document-sharing/document-sharing";
import {
  type DocumentRestore,
  type IDocumentRestoreListener,
} from "~/packages/document-versions/document-versions";
import {
  type ISpaceAccessGrantListener,
  type SpaceAccessGrant,
} from "~/packages/spaces/spaces";

type Constructor = {
  notificationService: Pick<NotificationService, "record" | "recordMany">;
  repository: Pick<
    NotificationRepository,
    "findEditorIds" | "findReadableUserIds" | "findReplyRecipientIds"
  >;
};

// The producers of ADR-0021, decisions 2-4: one listener object for the four
// domain events. Each method answers at once and does its work in a task of
// its own; `settled()` waits for the tasks still running, which is how the
// tests wait. A failed task is logged with `toSafeLogEntry` and lost
// (decision 2, point 4: no outbox).
class NotificationProducer
  implements
    IDocumentAccessGrantListener,
    IDocumentCommentWriteListener,
    IDocumentRestoreListener,
    ISpaceAccessGrantListener
{
  private readonly notificationService: Constructor["notificationService"];

  private readonly pending = new Set<Promise<void>>();

  private readonly repository: Constructor["repository"];

  public constructor({ notificationService, repository }: Constructor) {
    this.notificationService = notificationService;
    this.repository = repository;
  }

  // The first access or a raised role: the one who got it is told. The
  // domain service has already left out a lowered or unchanged role.
  public onDocumentAccessGranted({
    actorId,
    documentId,
    role,
    userId,
  }: DocumentAccessGrant): void {
    this.run("document access", async () => {
      await this.notificationService.record({
        draft: {
          type: NotificationType.DOCUMENT_ACCESS,
          actorId,
          documentId,
          role,
        },
        userId,
      });
    });
  }

  // One notification for the join or the role change, never one per document
  // of the space (decision 3.2).
  public onSpaceAccessGranted({
    actorId,
    role,
    spaceId,
    userId,
  }: SpaceAccessGrant): void {
    this.run("space access", async () => {
      await this.notificationService.record({
        draft: {
          type: NotificationType.SPACE_ACCESS,
          actorId,
          role,
          spaceId,
        },
        userId,
      });
    });
  }

  // The mentions of a write first (ADR-0021, decisions 4 and 5): each user
  // newly mentioned, not the author, who may read the document now and has
  // `mention` on gets one. A reply then goes to the authors of the thread's
  // other comments, minus exactly those who got a `mention`: a mentioned
  // person with `mention` off still gets the reply. A new thread and an edit
  // have no `comment-reply` recipients.
  public onCommentWritten({
    addedMentionIds,
    authorId,
    commentId,
    documentId,
    kind,
    threadId,
  }: DocumentCommentWrite): void {
    const mentioned = addedMentionIds.filter((userId) => userId !== authorId);

    if (kind !== "reply" && mentioned.length === 0) return;

    // Told: the users the mention write reached. Its own run, so a failed
    // mention write leaves the set empty and the replies still go to all.
    let told = new Set<string>();
    const mentions =
      mentioned.length === 0
        ? Promise.resolve()
        : this.run("mention", async () => {
            const readable = await this.repository.findReadableUserIds({
              documentId,
              userIds: mentioned,
            });

            told = new Set(
              await this.notificationService.recordMany({
                draft: {
                  type: NotificationType.MENTION,
                  actorId: authorId,
                  commentId,
                  documentId,
                  threadId,
                },
                userIds: readable,
              }),
            );
          });

    if (kind !== "reply") return;

    this.run("comment reply", async () => {
      await mentions;

      const userIds = await this.repository.findReplyRecipientIds({
        actorId: authorId,
        documentId,
        threadId,
      });

      await this.notificationService.recordMany({
        draft: {
          type: NotificationType.COMMENT_REPLY,
          actorId: authorId,
          documentId,
          threadId,
        },
        userIds: userIds.filter((userId) => !told.has(userId)),
      });
    });
  }

  // Only the editors; the actor, the viewers and the owner who is not a
  // member row are not told (decision 4).
  public onDocumentRestored({ actorId, documentId }: DocumentRestore): void {
    this.run("document restore", async () => {
      const userIds = await this.repository.findEditorIds({
        actorId,
        documentId,
      });

      await this.notificationService.recordMany({
        draft: {
          type: NotificationType.DOCUMENT_RESTORED,
          actorId,
          documentId,
        },
        userIds,
      });
    });
  }

  // Resolves when every write started so far, and any started meanwhile, is
  // done. Never rejects: a failure was logged by its task.
  public async settled(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }

  private run(label: string, work: () => Promise<void>): Promise<void> {
    const task: Promise<void> = work()
      .catch((error: unknown) => {
        console.error(
          `Writing a ${label} notification failed`,
          toSafeLogEntry(error),
        );
      })
      .finally(() => {
        this.pending.delete(task);
      });

    this.pending.add(task);

    return task;
  }
}

export { NotificationProducer };
