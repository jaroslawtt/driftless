import {
  COLLABORATION_FRAGMENT_NAME,
  DocumentCommentLimit,
  documentCommentListValidationSchema,
  documentCommentThreadDetailValidationSchema,
  documentContentToYXmlFragment,
  documentMentionableValidationSchema,
  documentResponseValidationSchema,
  encodeCollaborationState,
  NotificationLimit,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as Y from "yjs";
import { z } from "zod";
import { documentCommentMentionModel } from "./document-comment-mention.model";
import { DocumentCommentController } from "./document-comment.controller";
import { documentCommentModel } from "./document-comment.model";
import { DocumentCommentRepository } from "./document-comment.repository";
import { DocumentCommentService } from "./document-comment.service";
import { type DocumentCommentWrite } from "./libs/interfaces/interfaces";
import { HttpError } from "~/libs/exceptions/exceptions";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentMemberModel } from "~/packages/document-sharing/document-member.model";
import { DocumentSharingRepository } from "~/packages/document-sharing/document-sharing.repository";
import { documentModel } from "~/packages/documents/document.model";
import { userModel } from "~/packages/users/user.model";

// driftless_test is shared by every worktree: every test signs up random
// users and afterEach deletes only those; their documents, comments and
// mentions go with them through ON DELETE CASCADE.
const ids: string[] = [];

afterEach(async () => {
  // The notifications task of a write may still be running; let it end
  // before its users are deleted, or it only logs a foreign key error.
  await Bun.sleep(50);

  if (ids.length > 0) {
    await database.client
      .delete(userModel)
      .where(inArray(userModel.id, ids.splice(0)));
  }
});

type Actor = { id: string; token: string };

const signUp = async (fullName = "Mention Tester"): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName,
      email: `mentions-${crypto.randomUUID()}@example.com`,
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

  ids.push(body.user.id);

  return { id: body.user.id, token: body.session.token };
};

const request = async (
  actor: Actor,
  path: string,
  options: {
    method?: "DELETE" | "GET" | "PATCH" | "POST";
    body?: unknown;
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

const position = (): string => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  return Buffer.from(
    Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(fragment, 0),
    ),
  ).toString("base64");
};

const generationOf = async (documentId: string): Promise<string> => {
  const [row] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, documentId));

  return row?.generation ?? "";
};

type Mention = { end: number; start: number; userId: string };

const threadBody = async (
  documentId: string,
  overrides: Record<string, unknown> = {},
) => ({
  requestId: crypto.randomUUID(),
  generation: await generationOf(documentId),
  anchor: { start: position(), end: position() },
  quote: "Quarterly",
  body: "Hello @Ada",
  ...overrides,
});

const path = (documentId: string): string =>
  `/documents/${documentId}/comments`;

const startThread = async (
  actor: Actor,
  documentId: string,
  overrides: Record<string, unknown> = {},
) => {
  const response = await request(actor, path(documentId), {
    method: "POST",
    body: await threadBody(documentId, overrides),
  });

  expect(response.status).toBe(201);

  return documentCommentThreadDetailValidationSchema.parse(
    await response.json(),
  );
};

const share = async (
  documentId: string,
  member: Actor,
  role: "editor" | "viewer",
): Promise<void> => {
  const repository = new DocumentSharingRepository(database.client);
  const link = await repository.upsertLink({
    documentId,
    token: crypto.randomUUID(),
    role,
  });

  expect(
    (await repository.join({ token: link.token, userId: member.id }))
      ?.documentId,
  ).toBe(documentId);
};

const mentionRows = async (commentId: string) =>
  await database.client
    .select()
    .from(documentCommentMentionModel)
    .where(eq(documentCommentMentionModel.commentId, commentId));

const countComments = async (documentId: string): Promise<number> => {
  const rows = await database.client.execute<{ count: string }>(
    sql`select count(*)::text as count from document_comments c
      join document_comment_threads t on t.id = c.thread_id
      where t.document_id = ${documentId}::uuid`,
  );

  return Number(rows[0]?.count ?? 0);
};

type Setup = {
  documentId: string;
  owner: Actor;
  editor: Actor;
  viewer: Actor;
  stranger: Actor;
};

const setup = async (): Promise<Setup> => {
  const [owner, editor, viewer, stranger] = await Promise.all([
    signUp("Olga Owner"),
    signUp("Edgar Editor"),
    signUp("Vera Viewer"),
    signUp("Sam Stranger"),
  ]);
  const documentId = await createDocument(owner);

  await share(documentId, editor, "editor");
  await share(documentId, viewer, "viewer");

  return { documentId, owner, editor, viewer, stranger };
};

describe("mentions on a comment", () => {
  test("a thread keeps the ranges; the body stays plain text and every answer carries them", async () => {
    const { documentId, editor, owner, viewer } = await setup();
    const mentions: Mention[] = [
      { userId: editor.id, start: 6, end: 12 },
      { userId: viewer.id, start: 17, end: 22 },
    ];
    const detail = await startThread(owner, documentId, {
      body: "Hello @Edgar and @Vera",
      mentions,
    });

    expect(detail.firstComment.body).toBe("Hello @Edgar and @Vera");
    expect(detail.firstComment.mentions).toEqual(mentions);
    expect(detail.comments[0]?.mentions).toEqual(mentions);
    // No name or email in a mention.
    expect(Object.keys(detail.firstComment.mentions[0] ?? {}).sort()).toEqual([
      "end",
      "start",
      "userId",
    ]);

    const listed = documentCommentListValidationSchema.parse(
      await (await request(owner, path(documentId))).json(),
    );

    expect(listed.threads[0]?.firstComment.mentions).toEqual(mentions);

    const read = documentCommentThreadDetailValidationSchema.parse(
      await (await request(viewer, `${path(documentId)}/${detail.id}`)).json(),
    );

    expect(read.comments[0]?.mentions).toEqual(mentions);

    // A comment with no `mentions` has none.
    const plain = await startThread(owner, documentId, { mentions: undefined });

    expect(plain.firstComment.mentions).toEqual([]);
  });

  test("a viewer can mention and be mentioned", async () => {
    const { documentId, editor, viewer } = await setup();
    const byViewer = await startThread(viewer, documentId, {
      body: "Hi @Edgar",
      mentions: [{ userId: editor.id, start: 3, end: 9 }],
    });

    expect(byViewer.firstComment.mentions).toHaveLength(1);

    const response = await request(
      editor,
      `${path(documentId)}/${byViewer.id}/comments`,
      {
        method: "POST",
        body: {
          requestId: crypto.randomUUID(),
          body: "Thanks @Vera",
          mentions: [{ userId: viewer.id, start: 7, end: 12 }],
        },
      },
    );

    expect(response.status).toBe(201);
  });

  test("a mention of someone without access is 422 invalid-mention and writes nothing", async () => {
    const { documentId, owner, stranger } = await setup();
    const missing = crypto.randomUUID();
    const refused = await request(owner, path(documentId), {
      method: "POST",
      body: await threadBody(documentId, {
        mentions: [{ userId: stranger.id, start: 6, end: 10 }],
      }),
    });
    const refusedBody = await refused.json();

    expect(refused.status).toBe(422);
    expect(refusedBody).toMatchObject({ code: "invalid-mention" });
    // No title, no id of the document, nothing about who exists.
    expect(JSON.stringify(refusedBody)).not.toContain("Quarterly");
    expect(JSON.stringify(refusedBody)).not.toContain(documentId);
    expect(JSON.stringify(refusedBody)).not.toContain(stranger.id);

    // A user that does not exist is answered the same.
    const unknown = await request(owner, path(documentId), {
      method: "POST",
      body: await threadBody(documentId, {
        mentions: [{ userId: missing, start: 6, end: 10 }],
      }),
    });

    expect(unknown.status).toBe(422);
    expect(await unknown.json()).toEqual(refusedBody);
    expect(await countComments(documentId)).toBe(0);

    // One of two mentions without access refuses the whole comment.
    const mixed = await request(owner, path(documentId), {
      method: "POST",
      body: await threadBody(documentId, {
        mentions: [
          { userId: owner.id, start: 0, end: 5 },
          { userId: stranger.id, start: 6, end: 10 },
        ],
      }),
    });

    expect(mixed.status).toBe(422);
    expect(await countComments(documentId)).toBe(0);
  });

  test("a reply and an edit with a mention without access are refused and change nothing", async () => {
    const { documentId, owner, stranger } = await setup();
    const thread = await startThread(owner, documentId, { mentions: [] });
    const first = thread.comments[0];
    const reply = await request(
      owner,
      `${path(documentId)}/${thread.id}/comments`,
      {
        method: "POST",
        body: {
          requestId: crypto.randomUUID(),
          body: "Hello @Sam",
          mentions: [{ userId: stranger.id, start: 6, end: 10 }],
        },
      },
    );

    expect(reply.status).toBe(422);
    expect(await reply.json()).toMatchObject({ code: "invalid-mention" });
    expect(await countComments(documentId)).toBe(1);

    const edit = await request(
      owner,
      `${path(documentId)}/${thread.id}/comments/${first?.id}`,
      {
        method: "PATCH",
        body: {
          body: "Edited @Sam",
          mentions: [{ userId: stranger.id, start: 7, end: 11 }],
        },
      },
    );

    expect(edit.status).toBe(422);
    expect(await edit.json()).toMatchObject({ code: "invalid-mention" });

    const [row] = await database.client
      .select({ body: documentCommentModel.body })
      .from(documentCommentModel)
      .where(eq(documentCommentModel.id, first?.id ?? ""));

    expect(row?.body).toBe("Hello @Ada");
    expect(await mentionRows(first?.id ?? "")).toEqual([]);
  });

  test("a member who lost access can no longer be mentioned", async () => {
    const { documentId, editor, owner } = await setup();

    await database.client
      .delete(documentMemberModel)
      .where(eq(documentMemberModel.userId, editor.id));

    const response = await request(owner, path(documentId), {
      method: "POST",
      body: await threadBody(documentId, {
        mentions: [{ userId: editor.id, start: 6, end: 10 }],
      }),
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "invalid-mention" });
  });

  test("the schema refuses more than 20, a range outside the body, an overlap and a malformed mention", async () => {
    const { documentId, editor, owner } = await setup();
    const post = async (mentions: unknown, body = "Hello @Edgar") =>
      await request(owner, path(documentId), {
        method: "POST",
        body: await threadBody(documentId, { body, mentions }),
      });
    const one = (start: number, end: number): Mention => ({
      userId: editor.id,
      start,
      end,
    });

    // 21 ranges, each one character, in a body long enough for them.
    const long = "x".repeat(40);
    const twenty = Array.from({ length: 20 }, (_, index) =>
      one(index * 2, index * 2 + 1),
    );

    expect(DocumentCommentLimit.MENTIONS_MAX).toBe(20);
    expect((await post(twenty, long)).status).toBe(201);
    expect((await post([...twenty, one(30, 31)], long)).status).toBe(422);

    const outside = await post([one(6, 13)]);

    expect(outside.status).toBe(422);
    expect(await outside.json()).toEqual({
      message: "Invalid comment payload",
    });
    expect((await post([one(6, 12)])).status).toBe(201);
    expect((await post([one(-1, 3)])).status).toBe(422);
    expect((await post([one(5, 5)])).status).toBe(422);
    expect((await post([one(7, 5)])).status).toBe(422);
    expect((await post([one(0, 6), one(5, 9)])).status).toBe(422);
    // Touching ranges do not overlap.
    expect((await post([one(0, 6), one(6, 9)])).status).toBe(201);
    expect((await post([{ ...one(0, 3), extra: true }])).status).toBe(422);
    expect((await post([{ userId: "nope", start: 0, end: 3 }])).status).toBe(
      422,
    );
    expect((await post("Edgar")).status).toBe(422);
  });

  test("ranges count code points, not UTF-16 units", async () => {
    const { documentId, editor, owner } = await setup();
    const body = "📄📄 @Edgar";
    const post = async (start: number, end: number) =>
      await request(owner, path(documentId), {
        method: "POST",
        body: await threadBody(documentId, {
          body,
          mentions: [{ userId: editor.id, start, end }],
        }),
      });

    // The body is 9 code points but 11 UTF-16 units.
    expect((await post(3, 9)).status).toBe(201);
    expect((await post(3, 10)).status).toBe(422);
  });

  test("an edit replaces the mentions whole; no field means none", async () => {
    const { documentId, editor, owner, viewer } = await setup();
    const thread = await startThread(owner, documentId, {
      body: "Hi @Edgar",
      mentions: [{ userId: editor.id, start: 3, end: 9 }],
    });
    const commentId = thread.comments[0]?.id ?? "";
    const edit = async (body: string, mentions?: Mention[]) =>
      await request(
        owner,
        `${path(documentId)}/${thread.id}/comments/${commentId}`,
        {
          method: "PATCH",
          body: mentions === undefined ? { body } : { body, mentions },
        },
      );
    const response = await edit("Hi @Vera", [
      { userId: viewer.id, start: 3, end: 8 },
    ]);

    expect(response.status).toBe(200);
    expect(
      documentCommentThreadDetailValidationSchema.parse(await response.json())
        .comments[0]?.mentions,
    ).toEqual([{ userId: viewer.id, start: 3, end: 8 }]);
    expect((await mentionRows(commentId)).map(({ userId }) => userId)).toEqual([
      viewer.id,
    ]);

    expect((await edit("Hi everyone")).status).toBe(200);
    expect(await mentionRows(commentId)).toEqual([]);
  });

  test("two ranges of one person are stored; deleting the comment, the thread or the user removes them", async () => {
    const { documentId, editor, owner } = await setup();
    const doubled = await startThread(owner, documentId, {
      body: "@Edgar and @Edgar",
      mentions: [
        { userId: editor.id, start: 0, end: 6 },
        { userId: editor.id, start: 11, end: 17 },
      ],
    });
    const reply = await request(
      owner,
      `${path(documentId)}/${doubled.id}/comments`,
      {
        method: "POST",
        body: {
          requestId: crypto.randomUUID(),
          body: "@Edgar",
          mentions: [{ userId: editor.id, start: 0, end: 6 }],
        },
      },
    );
    const replyId =
      documentCommentThreadDetailValidationSchema.parse(await reply.json())
        .comments[1]?.id ?? "";
    const firstId = doubled.comments[0]?.id ?? "";

    expect(await mentionRows(firstId)).toHaveLength(2);
    expect(await mentionRows(replyId)).toHaveLength(1);

    const deleted = await request(
      owner,
      `${path(documentId)}/${doubled.id}/comments/${replyId}`,
      { method: "DELETE" },
    );

    expect(deleted.status).toBe(204);
    expect(await mentionRows(replyId)).toEqual([]);
    expect(await mentionRows(firstId)).toHaveLength(2);

    // The user goes: the rows of that user go with the account. The row is
    // seeded, so no notification task of the API races the delete.
    const gone = await signUp("Gone Soon");

    await database.client.insert(documentCommentMentionModel).values({
      commentId: firstId,
      userId: gone.id,
      rangeStart: 20,
      rangeEnd: 25,
    });
    expect(await mentionRows(firstId)).toHaveLength(3);
    await database.client.delete(userModel).where(eq(userModel.id, gone.id));
    expect(await mentionRows(firstId)).toHaveLength(2);

    const again = await startThread(owner, documentId, {
      body: "@Olga",
      mentions: [{ userId: owner.id, start: 0, end: 5 }],
    });
    const againId = again.comments[0]?.id ?? "";

    expect(await mentionRows(againId)).toHaveLength(1);
    expect(
      (
        await request(
          owner,
          `${path(documentId)}/${again.id}/comments/${againId}`,
          {
            method: "DELETE",
          },
        )
      ).status,
    ).toBe(204);
    expect(await mentionRows(againId)).toEqual([]);
  });

  test("the table refuses a range the check forbids", async () => {
    const { documentId, owner } = await setup();
    const thread = await startThread(owner, documentId, { mentions: [] });
    const commentId = thread.comments[0]?.id ?? "";
    const insert = async (rangeStart: number, rangeEnd: number) =>
      await database.client.insert(documentCommentMentionModel).values({
        commentId,
        userId: owner.id,
        rangeStart,
        rangeEnd,
      });

    await expect(insert(-1, 3)).rejects.toThrow();
    await expect(insert(3, 3)).rejects.toThrow();
    await expect(insert(0, 2001)).rejects.toThrow();
    await expect(insert(0, 2000)).resolves.toBeDefined();
    // The primary key is (comment, range_start).
    await expect(insert(0, 5)).rejects.toThrow();
  });
});

describe("what a write tells the listener", () => {
  const build = (): {
    calls: DocumentCommentWrite[];
    service: DocumentCommentService;
  } => {
    const calls: DocumentCommentWrite[] = [];
    const service = new DocumentCommentService({
      repository: new DocumentCommentRepository(database.client),
    });

    service.setWriteListener({
      onCommentWritten: (write) => {
        calls.push(write);
      },
    });

    return { calls, service };
  };

  test("a thread names all mentioned, a reply too, an edit only the new ones, each once", async () => {
    const { documentId, editor, owner, viewer } = await setup();
    const { calls, service } = build();
    const result = await service.createThread({
      documentId,
      payload: await threadBody(documentId, {
        body: "@Edgar @Edgar @Vera",
        mentions: [
          { userId: editor.id, start: 0, end: 6 },
          { userId: editor.id, start: 7, end: 13 },
          { userId: viewer.id, start: 14, end: 19 },
        ],
      }),
      userId: owner.id,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ kind: "thread", authorId: owner.id });
    expect([...(calls[0]?.addedMentionIds ?? [])].sort()).toEqual(
      [editor.id, viewer.id].sort(),
    );

    const commentId = result.detail.comments[0]?.id ?? "";
    const edit = (body: string, mentions: Mention[]) =>
      service.edit({
        commentId,
        documentId,
        payload: { body, mentions },
        threadId: result.detail.id,
        userId: owner.id,
      });

    // The same people again: nobody is new.
    await edit("@Edgar @Vera", [
      { userId: editor.id, start: 0, end: 6 },
      { userId: viewer.id, start: 7, end: 12 },
    ]);
    expect(calls[1]).toMatchObject({ kind: "edit", addedMentionIds: [] });

    // One new, one kept, one dropped.
    await edit("@Olga @Vera", [
      { userId: owner.id, start: 0, end: 5 },
      { userId: viewer.id, start: 6, end: 11 },
    ]);
    expect(calls[2]?.addedMentionIds).toEqual([owner.id]);

    // The mention dropped earlier is new again when it comes back.
    await edit("@Edgar @Olga", [
      { userId: editor.id, start: 0, end: 6 },
      { userId: owner.id, start: 7, end: 12 },
    ]);
    expect(calls[3]?.addedMentionIds).toEqual([editor.id]);

    // An edit with no mentions names nobody.
    await edit("Plain", []);
    expect(calls[4]?.addedMentionIds).toEqual([]);
  });

  test("a repeat of a request already applied writes and tells nothing", async () => {
    const { documentId, editor, owner } = await setup();
    const { calls, service } = build();
    const payload = await threadBody(documentId, {
      body: "@Edgar",
      mentions: [{ userId: editor.id, start: 0, end: 6 }],
    });
    const first = await service.createThread({
      documentId,
      payload,
      userId: owner.id,
    });
    const again = await service.createThread({
      documentId,
      payload,
      userId: owner.id,
    });

    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(calls).toHaveLength(1);

    const replyPayload = {
      requestId: crypto.randomUUID(),
      body: "@Edgar",
      mentions: [{ userId: editor.id, start: 0, end: 6 }],
    };

    await service.reply({
      documentId,
      payload: replyPayload,
      threadId: first.detail.id,
      userId: owner.id,
    });
    await service.reply({
      documentId,
      payload: replyPayload,
      threadId: first.detail.id,
      userId: owner.id,
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({
      kind: "reply",
      addedMentionIds: [editor.id],
    });
    expect(await countComments(documentId)).toBe(2);
  });
});

describe("mentionable", () => {
  const find = async (
    actor: Actor,
    documentId: string,
    q?: string,
  ): Promise<Response> =>
    await request(
      actor,
      `/documents/${documentId}/mentionable${
        q === undefined ? "" : `?q=${encodeURIComponent(q)}`
      }`,
    );
  const names = async (response: Response): Promise<string[]> => {
    expect(response.status).toBe(200);

    return documentMentionableValidationSchema
      .parse(await response.json())
      .items.map(({ fullName }) => fullName);
  };

  test("every role reads the owner and the members, never the caller, an outsider or an email", async () => {
    const { documentId, editor, owner, stranger, viewer } = await setup();

    for (const actor of [owner, editor, viewer]) {
      const response = await find(actor, documentId);
      const text = await response.clone().text();
      const found = await names(response);

      expect(text).not.toContain("@example.com");
      expect(text).not.toContain("email");
      expect(found).not.toContain(
        {
          [owner.id]: "Olga Owner",
          [editor.id]: "Edgar Editor",
          [viewer.id]: "Vera Viewer",
        }[actor.id] ?? "",
      );
      expect(found).not.toContain("Sam Stranger");
      expect(found).toHaveLength(2);
    }

    // The ids are the users' ids, ordered by name.
    const body = documentMentionableValidationSchema.parse(
      await (await find(viewer, documentId)).json(),
    );

    expect(body.items).toEqual([
      { id: editor.id, fullName: "Edgar Editor" },
      { id: owner.id, fullName: "Olga Owner" },
    ]);
    expect(Object.keys(body.items[0] ?? {}).sort()).toEqual(["fullName", "id"]);
    // An outsider has no access to the list.
    expect((await find(stranger, documentId)).status).toBe(404);
  });

  test("it matches the start of any word, ignoring case, and treats % and _ literally", async () => {
    const { documentId, owner } = await setup();
    const [ada, grace, odd] = await Promise.all([
      signUp("Ada King-Lovelace"),
      signUp("Grace Hopper"),
      signUp("100% Odd_Name"),
    ]);

    for (const member of [ada, grace, odd]) {
      await share(documentId, member, "viewer");
    }

    expect(await names(await find(owner, documentId, "ada"))).toEqual([
      "Ada King-Lovelace",
    ]);
    expect(await names(await find(owner, documentId, "HOPPER"))).toEqual([
      "Grace Hopper",
    ]);
    expect(await names(await find(owner, documentId, "King"))).toEqual([
      "Ada King-Lovelace",
    ]);
    // A word's middle is not its start; neither is the hyphen's other side.
    expect(await names(await find(owner, documentId, "opper"))).toEqual([]);
    expect(await names(await find(owner, documentId, "Lovelace"))).toEqual([]);
    expect(await names(await find(owner, documentId, "Ada K"))).toEqual([
      "Ada King-Lovelace",
    ]);
    expect(await names(await find(owner, documentId, "%"))).toEqual([]);
    expect(await names(await find(owner, documentId, "100%"))).toEqual([
      "100% Odd_Name",
    ]);
    expect(await names(await find(owner, documentId, "_"))).toEqual([]);
    expect(await names(await find(owner, documentId, "Odd_"))).toEqual([
      "100% Odd_Name",
    ]);
    // An empty q lists the first candidates.
    expect(await names(await find(owner, documentId, ""))).toHaveLength(5);
  });

  test("it answers at most ten, ordered by name then id", async () => {
    const { documentId, owner } = await setup();
    const members = await Promise.all(
      Array.from({ length: 12 }, () => signUp("Zed Same")),
    );

    for (const member of members) await share(documentId, member, "viewer");

    const body = documentMentionableValidationSchema.parse(
      await (await find(owner, documentId, "Zed")).json(),
    );

    expect(NotificationLimit.MENTIONABLE_MAX).toBe(10);
    expect(body.items).toHaveLength(10);
    expect(body.items.map(({ id }) => id)).toEqual(
      [...members.map(({ id }) => id)].sort().slice(0, 10),
    );
    // Same name: by id. Compare in the database's byte order of uuids.
    expect(body.items.map(({ id }) => id)).toEqual(
      [...body.items.map(({ id }) => id)].sort(),
    );
  });

  test("a document in Trash and an unknown or malformed id are 404", async () => {
    const { documentId, owner } = await setup();

    expect((await find(owner, crypto.randomUUID())).status).toBe(404);
    expect((await find(owner, "not-a-uuid")).status).toBe(404);

    const trashed = await request(owner, "/documents/trash", {
      method: "POST",
      body: { ids: [documentId] },
    });

    expect(trashed.status).toBe(204);
    expect((await find(owner, documentId)).status).toBe(404);
  });

  test("a bad q is 422 and sends nothing to the database", async () => {
    const { documentId, owner } = await setup();

    expect((await find(owner, documentId, "a".repeat(101))).status).toBe(422);
    expect((await find(owner, documentId, "a".repeat(100))).status).toBe(200);
    expect((await find(owner, documentId, "📄".repeat(100))).status).toBe(200);
    expect((await find(owner, documentId, "📄".repeat(101))).status).toBe(422);
    expect((await find(owner, documentId, "a\u0000b")).status).toBe(422);
    expect((await find(owner, documentId, "a\nb")).status).toBe(422);

    const repeated = await request(
      owner,
      `/documents/${documentId}/mentionable?q=a&q=b`,
    );

    expect(repeated.status).toBe(422);
    expect(await repeated.json()).toEqual({ message: "Invalid mention query" });

    const unknownKey = await request(
      owner,
      `/documents/${documentId}/mentionable?x=1`,
    );

    expect(unknownKey.status).toBe(422);
  });

  test("429 past 120 requests a minute carries Retry-After and counts per user", async () => {
    const { documentId, editor, owner } = await setup();
    // A frozen clock: no token comes back while the test runs. The handler
    // is the server application's for an HttpError.
    const app = new Hono();

    app.onError((error, context) =>
      error instanceof HttpError
        ? context.json({ message: error.message }, error.status, error.headers)
        : context.text("Internal Server Error", 500),
    );
    app.route(
      "/documents",
      new DocumentCommentController({
        documentCommentService: new DocumentCommentService({
          now: () => 1_000_000,
          repository: new DocumentCommentRepository(database.client),
        }),
        sessionPlugin,
      }).routes,
    );
    const call = async (actor: Actor, init: RequestInit = {}) =>
      await app.request(`/documents/${documentId}/mentionable`, {
        ...init,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${actor.token}`,
        },
      });

    for (
      let index = 0;
      index < NotificationLimit.MENTIONABLE_PER_MINUTE;
      index += 1
    ) {
      expect((await call(owner)).status).toBe(200);
    }

    const refused = await call(owner);

    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("1");
    expect(await refused.json()).toHaveProperty("message");
    // Another user is not affected, and the write bucket is a separate one.
    expect((await call(editor)).status).toBe(200);
    expect(
      (
        await app.request(path(documentId), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${owner.token}`,
          },
          body: JSON.stringify(await threadBody(documentId, { mentions: [] })),
        })
      ).status,
    ).toBe(201);
  });

  test("the bucket refills with time", async () => {
    const { documentId, owner } = await setup();
    let now = 1_000_000;
    const service = new DocumentCommentService({
      now: () => now,
      repository: new DocumentCommentRepository(database.client),
    });
    const call = () =>
      service.mentionable({ documentId, q: "", userId: owner.id });

    for (let index = 0; index < 120; index += 1) await call();

    await expect(call()).rejects.toMatchObject({
      code: "rate-limited",
      retryAfterSeconds: 1,
    });
    now += 500;
    await expect(call()).resolves.toBeDefined();
    await expect(call()).rejects.toMatchObject({ code: "rate-limited" });
  });
});
