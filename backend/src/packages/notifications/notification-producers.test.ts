import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  documentCommentThreadDetailValidationSchema,
  encodeCollaborationState,
  type NotificationTypeValue,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, inArray, sql } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { NotificationProducer } from "./libs/packages/notification-producer/notification-producer";
import { notificationModel } from "./notification.model";
import { NotificationRepository } from "./notification.repository";
import { notificationProducer, notificationService } from "./notifications";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { token } from "~/libs/packages/token/token";
import { DocumentCommentRepository } from "~/packages/document-comments/document-comment.repository";
import { DocumentCommentService } from "~/packages/document-comments/document-comment.service";
import { documentMemberModel } from "~/packages/document-sharing/document-member.model";
import { DocumentSharingRepository } from "~/packages/document-sharing/document-sharing.repository";
import { DocumentSharingService } from "~/packages/document-sharing/document-sharing.service";
import { DocumentVersionRepository } from "~/packages/document-versions/document-version.repository";
import { DocumentVersionService } from "~/packages/document-versions/document-version.service";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/document.repository";
import { userModel } from "~/packages/users/user.model";

// driftless_test is shared by every worktree: each test signs up random users
// and afterEach deletes only those users by id. Their documents, spaces,
// comments and notifications go with them through ON DELETE CASCADE.
const createdUserIds: string[] = [];

afterEach(async () => {
  await notificationProducer.settled();

  const ids = createdUserIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

type Actor = { id: string; token: string };
type Role = "editor" | "viewer";

const signUp = async (): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Producer Tester",
      email: `producers-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });

  expect(response.status).toBe(200);

  const body = z
    .object({
      user: z.object({ id: z.guid() }),
      session: z.object({ token: z.string() }),
    })
    .parse(await response.json());

  createdUserIds.push(body.user.id);

  return { id: body.user.id, token: body.session.token };
};

const request = async (
  actor: Actor,
  path: string,
  options: {
    body?: unknown;
    method?: "DELETE" | "GET" | "PATCH" | "POST" | "PUT";
  } = {},
): Promise<Response> =>
  await serverApp.app.request(path, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${actor.token}`,
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });

const state = (): string => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Quarterly plan" }],
        },
      ],
    },
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const encoded = encodeCollaborationState(Y.encodeStateAsUpdate(doc));

  doc.destroy();

  return encoded;
};

const createDocument = async (owner: Actor): Promise<string> => {
  const response = await request(owner, "/documents", {
    method: "POST",
    body: { state: state() },
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

// Rows of the user, newest first, once every started write is done.
const rowsOf = async (userId: string, type?: NotificationTypeValue) => {
  await notificationProducer.settled();

  return await database.client
    .select()
    .from(notificationModel)
    .where(
      and(
        eq(notificationModel.userId, userId),
        type === undefined ? undefined : eq(notificationModel.type, type),
      ),
    );
};

const setLink = async (
  owner: Actor,
  documentId: string,
  role: Role,
): Promise<string> => {
  const response = await request(owner, `/documents/${documentId}/share-link`, {
    method: "PUT",
    body: { role },
  });

  expect(response.status).toBe(200);

  return z.object({ token: z.string() }).parse(await response.json()).token;
};

const joinByLink = async (user: Actor, linkToken: string): Promise<void> => {
  const response = await request(user, `/share-links/${linkToken}/join`, {
    method: "POST",
  });

  expect(response.status).toBe(200);
};

const setMemberRole = async (
  owner: Actor,
  documentId: string,
  member: Actor,
  role: Role,
): Promise<void> => {
  const response = await request(
    owner,
    `/documents/${documentId}/members/${member.id}`,
    { method: "PATCH", body: { role } },
  );

  expect(response.status).toBe(200);
};

// Gives the user the role through a link and forgets the notification that
// access made: the tests below look at what happens next.
const share = async (
  owner: Actor,
  documentId: string,
  user: Actor,
  role: Role,
): Promise<void> => {
  await joinByLink(user, await setLink(owner, documentId, role));
  await notificationProducer.settled();
  await database.client
    .delete(notificationModel)
    .where(eq(notificationModel.userId, user.id));
};

const disable = async (
  user: Actor,
  type: NotificationTypeValue,
): Promise<void> => {
  const response = await request(user, "/notifications/preferences", {
    method: "PUT",
    body: { preferences: [{ type, inApp: false }] },
  });

  expect(response.status).toBe(200);
};

describe("document-access", () => {
  test("a first access by link and a raise by link or by the owner notify the member", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await joinByLink(member, await setLink(owner, documentId, "viewer"));

    const [first] = await rowsOf(member.id, "document-access");

    expect(first).toMatchObject({
      actorId: owner.id,
      documentId,
      role: "viewer",
      count: 1,
    });

    await joinByLink(member, await setLink(owner, documentId, "editor"));
    expect(await rowsOf(member.id, "document-access")).toHaveLength(2);

    const other = await signUp();

    await joinByLink(other, await setLink(owner, documentId, "viewer"));
    await setMemberRole(owner, documentId, other, "editor");

    const rows = await rowsOf(other.id, "document-access");

    expect(rows.map(({ role }) => role).sort()).toEqual(["editor", "viewer"]);
    // Nobody tells the owner about their own action.
    expect(await rowsOf(owner.id)).toEqual([]);
  });

  test("a lowered role, an unchanged role, a repeated join, a removal and the owner's own join produce nothing", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await joinByLink(member, await setLink(owner, documentId, "editor"));
    await notificationProducer.settled();
    await database.client
      .delete(notificationModel)
      .where(eq(notificationModel.userId, member.id));

    // The same link again: the role is not changed.
    await joinByLink(member, await setLink(owner, documentId, "editor"));
    // A link never lowers a role.
    await joinByLink(member, await setLink(owner, documentId, "viewer"));
    // Lowered, then the same role again.
    await setMemberRole(owner, documentId, member, "viewer");
    await setMemberRole(owner, documentId, member, "viewer");
    // The owner joins their own link.
    await joinByLink(owner, await setLink(owner, documentId, "editor"));
    // A removal.
    const removed = await request(
      owner,
      `/documents/${documentId}/members/${member.id}`,
      { method: "DELETE" },
    );

    expect(removed.status).toBe(204);
    expect(await rowsOf(member.id)).toEqual([]);
    expect(await rowsOf(owner.id)).toEqual([]);
  });

  test("a disabled preference makes no row", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await disable(member, "document-access");
    await joinByLink(member, await setLink(owner, documentId, "viewer"));

    expect(await rowsOf(member.id)).toEqual([]);
  });

  test("the effective role decides: a direct editor role on top of a space editor is no raise", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    // A member of the document's space: the space gives the editor role.
    await database.client.insert(documentMemberModel).values({
      documentId,
      userId: member.id,
      role: "editor",
      spaceRole: "editor",
    });
    await setMemberRole(owner, documentId, member, "editor");
    expect(await rowsOf(member.id)).toEqual([]);

    // A viewer through the space raised by a direct editor role is a raise.
    const viewer = await signUp();

    await database.client.insert(documentMemberModel).values({
      documentId,
      userId: viewer.id,
      role: "viewer",
      spaceRole: "viewer",
    });
    await setMemberRole(owner, documentId, viewer, "editor");
    expect(await rowsOf(viewer.id, "document-access")).toHaveLength(1);

    // And a direct viewer role below the space's editor role changes nothing.
    await setMemberRole(owner, documentId, member, "viewer");
    expect(await rowsOf(member.id)).toEqual([]);
  });
});

describe("space-access", () => {
  const createSpace = async (owner: Actor): Promise<string> => {
    const response = await request(owner, "/spaces", {
      method: "POST",
      body: { name: "Design team" },
    });

    expect(response.status).toBe(201);

    return z.object({ id: z.guid() }).parse(await response.json()).id;
  };
  const setSpaceLink = async (
    owner: Actor,
    spaceId: string,
    role: Role,
  ): Promise<string> => {
    const response = await request(owner, `/spaces/${spaceId}/share-link`, {
      method: "PUT",
      body: { role },
    });

    expect(response.status).toBe(200);

    return z.object({ token: z.string() }).parse(await response.json()).token;
  };
  const joinSpace = async (user: Actor, linkToken: string): Promise<void> => {
    const response = await request(user, `/space-links/${linkToken}/join`, {
      method: "POST",
    });

    expect(response.status).toBe(200);
  };

  test("a join of a space with ten documents makes one space-access and no document-access", async () => {
    const owner = await signUp();
    const member = await signUp();
    const spaceId = await createSpace(owner);
    const ids: string[] = [];

    for (let index = 0; index < 10; index += 1) {
      ids.push(await createDocument(owner));
    }

    const moved = await request(owner, "/documents/move", {
      method: "POST",
      body: { ids, spaceId },
    });

    expect(moved.status).toBe(204);

    await joinSpace(member, await setSpaceLink(owner, spaceId, "viewer"));

    const rows = await rowsOf(member.id);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "space-access",
      spaceId,
      actorId: owner.id,
      role: "viewer",
      documentId: null,
    });
    expect(await rowsOf(owner.id)).toEqual([]);
  });

  test("a raise through the link or by the owner adds one more; a lowering, a repeat, a removal and the owner's own join add nothing", async () => {
    const owner = await signUp();
    const member = await signUp();
    const spaceId = await createSpace(owner);

    await joinSpace(member, await setSpaceLink(owner, spaceId, "viewer"));
    // A repeat with the same role and a link with a lower one.
    await joinSpace(member, await setSpaceLink(owner, spaceId, "viewer"));
    expect(await rowsOf(member.id)).toHaveLength(1);

    // A raise by the link.
    await joinSpace(member, await setSpaceLink(owner, spaceId, "editor"));
    expect(await rowsOf(member.id)).toHaveLength(2);

    // A lowering, the same role again, the owner's own join, a removal.
    const patch = async (role: Role) =>
      await request(owner, `/spaces/${spaceId}/members/${member.id}`, {
        method: "PATCH",
        body: { role },
      });

    expect((await patch("viewer")).status).toBe(200);
    expect((await patch("viewer")).status).toBe(200);
    await joinSpace(owner, await setSpaceLink(owner, spaceId, "editor"));
    expect(await rowsOf(member.id)).toHaveLength(2);

    // A raise by the owner.
    expect((await patch("editor")).status).toBe(200);
    expect(await rowsOf(member.id, "space-access")).toHaveLength(3);

    const removed = await request(
      owner,
      `/spaces/${spaceId}/members/${member.id}`,
      { method: "DELETE" },
    );

    expect(removed.status).toBe(204);
    expect(await rowsOf(member.id)).toHaveLength(3);
    expect(await rowsOf(owner.id)).toEqual([]);
  });

  test("a disabled preference makes no row", async () => {
    const owner = await signUp();
    const member = await signUp();
    const spaceId = await createSpace(owner);

    await disable(member, "space-access");
    await joinSpace(member, await setSpaceLink(owner, spaceId, "viewer"));

    expect(await rowsOf(member.id)).toEqual([]);
  });
});

describe("comment-reply", () => {
  const position = (): string => {
    const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    return Buffer.from(
      Y.encodeRelativePosition(
        Y.createRelativePositionFromTypeIndex(fragment, 0),
      ),
    ).toString("base64");
  };
  const startThread = async (
    author: Actor,
    documentId: string,
  ): Promise<string> => {
    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const response = await request(
      author,
      `/documents/${documentId}/comments`,
      {
        method: "POST",
        body: {
          requestId: crypto.randomUUID(),
          generation: row?.generation,
          anchor: { start: position(), end: position() },
          quote: "Quarterly",
          body: "First",
        },
      },
    );

    expect(response.status).toBe(201);

    return documentCommentThreadDetailValidationSchema.parse(
      await response.json(),
    ).id;
  };
  const reply = async (
    author: Actor,
    documentId: string,
    threadId: string,
  ): Promise<void> => {
    const response = await request(
      author,
      `/documents/${documentId}/comments/${threadId}/comments`,
      {
        method: "POST",
        body: { requestId: crypto.randomUUID(), body: "A reply" },
      },
    );

    expect(response.status).toBe(201);
  };

  test("a reply goes to the authors of the other comments: not its author, not an owner who never wrote", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");

    const threadId = await startThread(first, documentId);

    // A new thread tells no one.
    expect(await rowsOf(first.id)).toEqual([]);

    await reply(second, documentId, threadId);

    const [row] = await rowsOf(first.id, "comment-reply");

    expect(row).toMatchObject({
      actorId: second.id,
      documentId,
      threadId,
      count: 1,
    });
    // Its own author and the owner, who never wrote in the thread.
    expect(await rowsOf(second.id, "comment-reply")).toEqual([]);
    expect(await rowsOf(owner.id)).toEqual([]);

    // The owner replies: the two authors are told, the unread row of the
    // first merges.
    await reply(owner, documentId, threadId);
    expect((await rowsOf(first.id, "comment-reply"))[0]).toMatchObject({
      actorId: owner.id,
      count: 2,
    });
    expect(await rowsOf(second.id, "comment-reply")).toHaveLength(1);
    expect(await rowsOf(owner.id)).toEqual([]);

    // Now the owner has written in the thread and hears the next reply.
    await reply(first, documentId, threadId);
    expect(await rowsOf(owner.id, "comment-reply")).toHaveLength(1);
    expect(await rowsOf(first.id, "comment-reply")).toHaveLength(1);
  });

  test("an author who lost access, an edit and a disabled preference make no row", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const third = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");
    await share(owner, documentId, third, "editor");

    const threadId = await startThread(first, documentId);

    await reply(second, documentId, threadId);
    await notificationProducer.settled();
    await database.client
      .delete(notificationModel)
      .where(inArray(notificationModel.userId, [first.id, second.id]));
    await disable(first, "comment-reply");
    await database.client
      .delete(documentMemberModel)
      .where(
        and(
          eq(documentMemberModel.documentId, documentId),
          eq(documentMemberModel.userId, second.id),
        ),
      );
    await reply(third, documentId, threadId);

    // `first` turned the type off, `second` has no access any more.
    expect(await rowsOf(first.id)).toEqual([]);
    expect(await rowsOf(second.id)).toEqual([]);

    const comment = await database.client.execute<{ id: string }>(
      sql`select id from document_comments where thread_id = ${threadId}::uuid and author_id = ${third.id}::uuid`,
    );
    const edited = await request(
      third,
      `/documents/${documentId}/comments/${threadId}/comments/${comment[0]?.id}`,
      { method: "PATCH", body: { body: "Edited" } },
    );

    expect(edited.status).toBe(200);
    expect(await rowsOf(second.id)).toEqual([]);
    expect(await rowsOf(first.id)).toEqual([]);
  });

  test("a repeated request makes no second notification", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, member, "editor");

    const threadId = await startThread(owner, documentId);
    const body = { requestId: crypto.randomUUID(), body: "Once" };
    const path = `/documents/${documentId}/comments/${threadId}/comments`;

    expect((await request(member, path, { method: "POST", body })).status).toBe(
      201,
    );
    expect((await request(member, path, { method: "POST", body })).status).toBe(
      200,
    );
    expect((await rowsOf(owner.id, "comment-reply"))[0]?.count).toBe(1);
  });
});

describe("mention", () => {
  type Mention = { end: number; start: number; userId: string };

  const position = (): string => {
    const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    return Buffer.from(
      Y.encodeRelativePosition(
        Y.createRelativePositionFromTypeIndex(fragment, 0),
      ),
    ).toString("base64");
  };
  const mentionOf = (user: Actor, start = 0): Mention => ({
    userId: user.id,
    start,
    end: start + 3,
  });
  const startThread = async (
    author: Actor,
    documentId: string,
    mentions: Mention[] = [],
  ): Promise<{ commentId: string; threadId: string }> => {
    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const response = await request(
      author,
      `/documents/${documentId}/comments`,
      {
        method: "POST",
        body: {
          requestId: crypto.randomUUID(),
          generation: row?.generation,
          anchor: { start: position(), end: position() },
          quote: "Quarterly",
          body: "@A1 @B2 first",
          mentions,
        },
      },
    );

    expect(response.status).toBe(201);

    const detail = documentCommentThreadDetailValidationSchema.parse(
      await response.json(),
    );

    return { commentId: detail.comments[0]?.id ?? "", threadId: detail.id };
  };
  const reply = async (
    author: Actor,
    documentId: string,
    threadId: string,
    mentions: Mention[] = [],
    requestId: string = crypto.randomUUID(),
  ): Promise<Response> =>
    await request(
      author,
      `/documents/${documentId}/comments/${threadId}/comments`,
      {
        method: "POST",
        body: { requestId, body: "@A1 @B2 reply", mentions },
      },
    );
  const edit = async (
    author: Actor,
    documentId: string,
    threadId: string,
    commentId: string,
    mentions: Mention[],
  ): Promise<void> => {
    const response = await request(
      author,
      `/documents/${documentId}/comments/${threadId}/comments/${commentId}`,
      { method: "PATCH", body: { body: "@A1 @B2 edited", mentions } },
    );

    expect(response.status).toBe(200);
  };

  test("a new thread mentions people and tells only them; the author's own mention is silent", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const viewer = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, editor, "editor");
    await share(owner, documentId, viewer, "viewer");

    const { commentId, threadId } = await startThread(editor, documentId, [
      mentionOf(viewer),
      mentionOf(owner, 4),
      mentionOf(editor, 8),
    ]);
    const [row] = await rowsOf(viewer.id, "mention");

    // A viewer is told, with ids only.
    expect(row).toMatchObject({
      actorId: editor.id,
      commentId,
      count: 1,
      documentId,
      readAt: null,
      threadId,
    });
    expect(await rowsOf(owner.id, "mention")).toHaveLength(1);
    // Mentioning oneself is allowed and tells no one.
    expect(await rowsOf(editor.id)).toEqual([]);
    expect(await rowsOf(viewer.id, "comment-reply")).toEqual([]);
  });

  test("a mentioned thread author gets one mention and no comment-reply; the others get the reply", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const third = await signUp();
    const documentId = await createDocument(owner);

    for (const member of [first, second, third]) {
      await share(owner, documentId, member, "editor");
    }

    const { threadId } = await startThread(first, documentId);

    await reply(second, documentId, threadId);
    await notificationProducer.settled();
    await database.client
      .delete(notificationModel)
      .where(inArray(notificationModel.userId, [first.id, second.id]));

    // `third` replies, mentioning `first`; `second` wrote in the thread too.
    expect(
      (await reply(third, documentId, threadId, [mentionOf(first)])).status,
    ).toBe(201);

    const mentions = await rowsOf(first.id, "mention");

    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ actorId: third.id, threadId });
    expect(await rowsOf(first.id, "comment-reply")).toEqual([]);
    expect(await rowsOf(second.id, "comment-reply")).toHaveLength(1);
    expect(await rowsOf(second.id, "mention")).toEqual([]);
  });

  test("with mention off and comment-reply on, the mentioned thread author gets comment-reply", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");

    const { threadId } = await startThread(first, documentId);

    await disable(first, "mention");
    expect(
      (await reply(second, documentId, threadId, [mentionOf(first)])).status,
    ).toBe(201);

    expect(await rowsOf(first.id, "mention")).toEqual([]);

    const replies = await rowsOf(first.id, "comment-reply");

    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ actorId: second.id, threadId });
  });

  test("with both types off, nothing; with comment-reply off the mention still comes", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");

    const { threadId } = await startThread(first, documentId);

    await disable(first, "comment-reply");
    await reply(second, documentId, threadId, [mentionOf(first)]);
    expect(await rowsOf(first.id, "mention")).toHaveLength(1);
    expect(await rowsOf(first.id, "comment-reply")).toEqual([]);

    await disable(first, "mention");
    await database.client
      .delete(notificationModel)
      .where(eq(notificationModel.userId, first.id));
    await reply(second, documentId, threadId, [mentionOf(first)]);
    expect(await rowsOf(first.id)).toEqual([]);
  });

  test("an edit tells only the users it newly mentions, once", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");

    const { commentId, threadId } = await startThread(owner, documentId, [
      mentionOf(first),
    ]);

    expect(await rowsOf(first.id, "mention")).toHaveLength(1);

    // Same mention again, with a new one: only `second` is new.
    await edit(owner, documentId, threadId, commentId, [
      mentionOf(first),
      mentionOf(second, 4),
    ]);
    expect(await rowsOf(first.id, "mention")).toHaveLength(1);
    expect(await rowsOf(second.id, "mention")).toHaveLength(1);

    // Dropping a mention revokes nothing; editing the same set adds nothing.
    await edit(owner, documentId, threadId, commentId, [mentionOf(second)]);
    await edit(owner, documentId, threadId, commentId, [mentionOf(second)]);
    expect(await rowsOf(first.id, "mention")).toHaveLength(1);
    expect(await rowsOf(second.id, "mention")).toHaveLength(1);
    // An edit never makes a comment-reply.
    expect(await rowsOf(first.id, "comment-reply")).toEqual([]);
    expect(await rowsOf(second.id, "comment-reply")).toEqual([]);
  });

  test("a repeated request and a repeated event make no second mention", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, member, "editor");

    const { commentId, threadId } = await startThread(owner, documentId);
    const requestId = crypto.randomUUID();

    expect(
      (await reply(owner, documentId, threadId, [mentionOf(member)], requestId))
        .status,
    ).toBe(201);
    expect(
      (await reply(owner, documentId, threadId, [mentionOf(member)], requestId))
        .status,
    ).toBe(200);
    expect(await rowsOf(member.id, "mention")).toHaveLength(1);

    // The event delivered twice is one row (the partial unique index).
    notificationProducer.onCommentWritten({
      addedMentionIds: [member.id],
      authorId: owner.id,
      commentId,
      documentId,
      kind: "edit",
      threadId,
    });
    notificationProducer.onCommentWritten({
      addedMentionIds: [member.id],
      authorId: owner.id,
      commentId,
      documentId,
      kind: "edit",
      threadId,
    });
    expect(
      (await rowsOf(member.id, "mention")).filter(
        (row) => row.commentId === commentId,
      ),
    ).toHaveLength(1);
  });

  test("a user who lost access since the comment was checked is not told", async () => {
    const owner = await signUp();
    const member = await signUp();
    const stranger = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, member, "viewer");

    const { commentId, threadId } = await startThread(owner, documentId);

    await database.client
      .delete(documentMemberModel)
      .where(eq(documentMemberModel.userId, member.id));
    notificationProducer.onCommentWritten({
      addedMentionIds: [member.id, stranger.id],
      authorId: owner.id,
      commentId,
      documentId,
      kind: "thread",
      threadId,
    });

    expect(await rowsOf(member.id)).toEqual([]);
    expect(await rowsOf(stranger.id)).toEqual([]);

    // The same event for a document in Trash tells no one either.
    await share(owner, documentId, member, "viewer");
    await request(owner, "/documents/trash", {
      method: "POST",
      body: { ids: [documentId] },
    });
    notificationProducer.onCommentWritten({
      addedMentionIds: [member.id],
      authorId: owner.id,
      commentId,
      documentId,
      kind: "thread",
      threadId,
    });
    expect(await rowsOf(member.id, "mention")).toEqual([]);
  });

  test("a failed mention write does not drop the reply notifications", async () => {
    const owner = await signUp();
    const first = await signUp();
    const second = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, first, "editor");
    await share(owner, documentId, second, "editor");

    const { commentId, threadId } = await startThread(first, documentId);

    await reply(second, documentId, threadId);
    await notificationProducer.settled();
    await database.client
      .delete(notificationModel)
      .where(eq(notificationModel.userId, first.id));

    // A producer whose mention writes throw and whose other writes are real.
    const failing = new NotificationProducer({
      notificationService: {
        record: notificationService.record.bind(notificationService),
        recordMany: async (input) => {
          if (input.draft.type === "mention") throw new Error("mention down");

          return await notificationService.recordMany(input);
        },
      },
      repository: new NotificationRepository(database.client),
    });

    failing.onCommentWritten({
      addedMentionIds: [first.id],
      authorId: second.id,
      commentId,
      documentId,
      kind: "reply",
      threadId,
    });
    await failing.settled();

    // Nobody counts as told: the mentioned thread author still gets the reply.
    expect(await rowsOf(first.id, "mention")).toEqual([]);
    expect(await rowsOf(first.id, "comment-reply")).toHaveLength(1);
  });

  test("the answer does not wait for the mention to be written", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, member, "editor");

    const hanging = new Promise<void>(() => {});
    const service = new DocumentCommentService({
      repository: new DocumentCommentRepository(database.client),
    });

    service.setWriteListener({ onCommentWritten: () => hanging });

    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const result = await service.createThread({
      documentId,
      payload: {
        requestId: crypto.randomUUID(),
        generation: row?.generation ?? "",
        anchor: { start: position(), end: position() },
        quote: "Quarterly",
        body: "@A1",
        mentions: [mentionOf(member)],
      },
      userId: owner.id,
    });

    expect(result.created).toBe(true);
    expect(await rowsOf(member.id)).toEqual([]);
  });
});

describe("document-restored", () => {
  const content = (text: string): DocumentContent => ({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text }],
      },
    ],
  });
  const restoring = (
    listener?: Parameters<DocumentVersionService["setRestoreListener"]>[0],
  ) => {
    const service = new DocumentVersionService(
      new DocumentVersionRepository(database.client),
      { restoreEnabled: true },
    );

    service.setRestoreListener(listener ?? notificationProducer);

    return service;
  };
  const checkpoint = async (
    owner: Actor,
    documentId: string,
  ): Promise<string> => {
    const response = await request(owner, `/documents/${documentId}/versions`, {
      method: "POST",
      body: { name: "Before the change" },
    });

    expect(response.status).toBe(201);

    return z
      .object({ version: z.object({ id: z.guid() }) })
      .parse(await response.json()).version.id;
  };
  const change = async (documentId: string): Promise<void> => {
    await database.client
      .update(documentModel)
      .set({ content: content("A later title"), title: "A later title" })
      .where(eq(documentModel.id, documentId));
  };
  const restore = async (
    service: DocumentVersionService,
    {
      documentId,
      operationId = crypto.randomUUID(),
      prepared,
      userId,
      versionId,
    }: {
      documentId: string;
      operationId?: string;
      prepared?: string;
      userId: string;
      versionId: string;
    },
  ) => {
    const { token: restoreToken } =
      prepared === undefined
        ? await service.prepareRestore({ documentId, userId })
        : { token: prepared };

    return {
      restoreToken,
      result: await service.restore({
        documentId,
        payload: { operationId, token: restoreToken },
        userId,
        versionId,
      }),
    };
  };

  test("the editors are told, not the viewer and not the owner who restored", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const otherEditor = await signUp();
    const viewer = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, editor, "editor");
    await share(owner, documentId, otherEditor, "editor");
    await share(owner, documentId, viewer, "viewer");

    const versionId = await checkpoint(owner, documentId);

    await change(documentId);

    const { result } = await restore(restoring(), {
      documentId,
      userId: owner.id,
      versionId,
    });

    expect(result.outcome).toBe("restored");
    expect(await rowsOf(editor.id, "document-restored")).toHaveLength(1);
    expect((await rowsOf(editor.id, "document-restored"))[0]).toMatchObject({
      actorId: owner.id,
      documentId,
    });
    expect(await rowsOf(otherEditor.id, "document-restored")).toHaveLength(1);
    expect(await rowsOf(viewer.id, "document-restored")).toEqual([]);
    expect(await rowsOf(owner.id)).toEqual([]);
  });

  test("a stored retry of the same operation and an already-current version make no notification", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, editor, "editor");

    const versionId = await checkpoint(owner, documentId);
    const service = restoring();

    // The document equals the version: already current, no safeguard.
    const current = await restore(service, {
      documentId,
      userId: owner.id,
      versionId,
    });

    expect(current.result.outcome).toBe("already-current");
    expect(await rowsOf(editor.id)).toEqual([]);

    await change(documentId);

    const operationId = crypto.randomUUID();
    const first = await restore(service, {
      documentId,
      operationId,
      userId: owner.id,
      versionId,
    });

    expect(first.result.outcome).toBe("restored");
    expect(await rowsOf(editor.id, "document-restored")).toHaveLength(1);

    // The same operation id and payload: the stored result, nothing replaced.
    const retry = await restore(service, {
      documentId,
      operationId,
      prepared: first.restoreToken,
      userId: owner.id,
      versionId,
    });

    expect(retry.result.outcome).toBe("restored");
    expect(await rowsOf(editor.id, "document-restored")).toHaveLength(1);
  });

  test("a disabled preference makes no row", async () => {
    const owner = await signUp();
    const editor = await signUp();
    const documentId = await createDocument(owner);

    await share(owner, documentId, editor, "editor");
    await disable(editor, "document-restored");

    const versionId = await checkpoint(owner, documentId);

    await change(documentId);
    await restore(restoring(), {
      documentId,
      userId: owner.id,
      versionId,
    });

    expect(await rowsOf(editor.id)).toEqual([]);
  });

  test("a restore does not wait for a listener that never answers", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const versionId = await checkpoint(owner, documentId);

    await change(documentId);

    const { result } = await restore(
      restoring({ onDocumentRestored: () => new Promise<void>(() => {}) }),
      { documentId, userId: owner.id, versionId },
    );

    expect(result.outcome).toBe("restored");
  });
});

describe("listeners that fail or hang", () => {
  test("a throwing or rejecting access listener changes no answer; a hanging one does not delay it", async () => {
    const owner = await signUp();
    const member = await signUp();
    const documentId = await createDocument(owner);
    const service = new DocumentSharingService({
      documentRepository: new DocumentRepository(database.client),
      documentSharingRepository: new DocumentSharingRepository(database.client),
      token,
    });
    const link = await service.setLink({
      documentId,
      role: "viewer",
      userId: owner.id,
    });

    service.setAccessGrantListener({
      onDocumentAccessGranted: () => {
        throw new Error("secret@example.com");
      },
    });
    expect(
      await service.join({ token: link.token, userId: member.id }),
    ).toEqual({ documentId, access: "viewer" });

    service.setAccessGrantListener({
      onDocumentAccessGranted: async () => {
        await Promise.resolve();
        throw new Error("secret@example.com");
      },
    });
    expect(
      (
        await service.updateMember({
          documentId,
          memberId: member.id,
          role: "editor",
          userId: owner.id,
        })
      ).role,
    ).toBe("editor");

    service.setAccessGrantListener({
      onDocumentAccessGranted: () => new Promise<void>(() => {}),
    });
    await service.updateMember({
      documentId,
      memberId: member.id,
      role: "viewer",
      userId: owner.id,
    });
    await setMemberRoleViaService(service, owner, documentId, member);
  });

  const setMemberRoleViaService = async (
    service: DocumentSharingService,
    owner: Actor,
    documentId: string,
    member: Actor,
  ): Promise<void> => {
    // The member is a viewer: a raise reaches the hanging listener and the
    // answer still comes.
    const updated = await service.updateMember({
      documentId,
      memberId: member.id,
      role: "editor",
      userId: owner.id,
    });

    expect(updated.role).toBe("editor");
  };

  test("a reply does not wait for a listener that never answers", async () => {
    const owner = await signUp();
    const documentId = await createDocument(owner);
    const service = new DocumentCommentService({
      repository: new DocumentCommentRepository(database.client),
    });
    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);
    const position = Buffer.from(
      Y.encodeRelativePosition(
        Y.createRelativePositionFromTypeIndex(fragment, 0),
      ),
    ).toString("base64");

    service.setWriteListener({
      onCommentWritten: () => new Promise<void>(() => {}),
    });

    const created = await service.createThread({
      documentId,
      payload: {
        requestId: crypto.randomUUID(),
        generation: row?.generation ?? "",
        anchor: { start: position, end: position },
        quote: "Quarterly",
        body: "First",
      },
      userId: owner.id,
    });
    const replied = await service.reply({
      documentId,
      payload: { requestId: crypto.randomUUID(), body: "Second" },
      threadId: created.detail.id,
      userId: owner.id,
    });

    expect(replied.created).toBe(true);
  });
});
