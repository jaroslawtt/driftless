import {
  COLLABORATION_FRAGMENT_NAME,
  COLLABORATION_PROTOCOL_VERSION,
  documentContentToYXmlFragment,
  documentResponseValidationSchema,
  encodeCollaborationState,
  getDocumentSchemaVersion,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import * as Y from "yjs";
import { z } from "zod";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { sessionPlugin } from "~/packages/auth/auth";
import { CollaborationTicketController } from "~/packages/collaboration/collaboration-ticket.controller";
import { type CollaborationService } from "~/packages/collaboration/collaboration.service";
import { DocumentSharingRepository } from "~/packages/document-sharing/document-sharing.repository";
import { documentModel } from "~/packages/documents/document.model";
import { notificationProducer } from "~/packages/notifications/notifications";
import { userModel } from "~/packages/users/user.model";

// A name is read live (ADR-0024, decision 14): a change shows at once in
// every answer that names a person, with no copy to refresh, and presence
// takes it from the next collaboration ticket. driftless_test is shared:
// each test signs up its own users and afterEach deletes only those; their
// documents, comments and notifications go with them by cascade.
const ids: string[] = [];

afterEach(async () => {
  await notificationProducer.settled();

  if (ids.length > 0) {
    await database.client
      .delete(userModel)
      .where(inArray(userModel.id, ids.splice(0)));
  }
});

type Actor = { id: string; token: string };

const signUp = async (fullName: string): Promise<Actor> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName,
      email: `live-name-${crypto.randomUUID()}@example.com`,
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
  options: { body?: unknown; method?: "GET" | "PATCH" | "POST" | "PUT" } = {},
): Promise<Response> => {
  return await serverApp.app.request(path, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${actor.token}`,
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
};

const createDocument = async (owner: Actor): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Launch plan" }],
        },
      ],
    },
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const state = encodeCollaborationState(Y.encodeStateAsUpdate(doc));

  doc.destroy();

  const response = await request(owner, "/documents", {
    method: "POST",
    body: { state },
  });

  expect(response.status).toBe(201);

  return documentResponseValidationSchema.parse(await response.json()).id;
};

const share = async (documentId: string, member: Actor): Promise<void> => {
  const repository = new DocumentSharingRepository(database.client);
  const link = await repository.upsertLink({
    documentId,
    token: crypto.randomUUID(),
    role: "editor",
  });

  expect(
    (await repository.join({ token: link.token, userId: member.id }))
      ?.documentId,
  ).toBe(documentId);
};

const position = (): string => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  return Buffer.from(
    Y.encodeRelativePosition(
      Y.createRelativePositionFromTypeIndex(fragment, 0),
    ),
  ).toString("base64");
};

const rename = async (actor: Actor, fullName: string): Promise<void> => {
  const response = await request(actor, "/account/profile", {
    method: "PATCH",
    body: { fullName },
  });

  expect(response.status).toBe(200);
};

const ownerInList = async (
  reader: Actor,
  documentId: string,
): Promise<string | undefined> => {
  const response = await request(reader, "/documents?pageSize=50");

  expect(response.status).toBe(200);

  const body = z
    .object({
      items: z.array(
        z.object({ id: z.string(), owner: z.object({ fullName: z.string() }) }),
      ),
    })
    .parse(await response.json());

  return body.items.find((item) => item.id === documentId)?.owner.fullName;
};

const commentAuthors = async (
  reader: Actor,
  documentId: string,
): Promise<(null | string)[]> => {
  const response = await request(reader, `/documents/${documentId}/comments`);

  expect(response.status).toBe(200);

  const body = z
    .object({
      threads: z.array(
        z.object({
          firstComment: z.object({
            author: z.object({ fullName: z.string() }).nullable(),
          }),
        }),
      ),
    })
    .parse(await response.json());

  return body.threads.map(
    (thread) => thread.firstComment.author?.fullName ?? null,
  );
};

// The owner of a space the reader joined by its link, as GET /spaces names it.
const spaceOwner = async (
  reader: Actor,
  spaceId: string,
): Promise<string | undefined> => {
  const response = await request(reader, "/spaces");

  expect(response.status).toBe(200);

  const body = z
    .object({
      spaces: z.array(
        z.object({
          id: z.string(),
          owner: z.object({ fullName: z.string() }),
        }),
      ),
    })
    .parse(await response.json());

  return body.spaces.find((space) => space.id === spaceId)?.owner.fullName;
};

const joinSpace = async (owner: Actor, member: Actor): Promise<string> => {
  const created = await request(owner, "/spaces", {
    method: "POST",
    body: { name: "Team" },
  });

  expect(created.status).toBe(201);

  const { id } = z.object({ id: z.string() }).parse(await created.json());
  const link = await request(owner, `/spaces/${id}/share-link`, {
    method: "PUT",
    body: { role: "viewer" },
  });
  const { token } = z.object({ token: z.string() }).parse(await link.json());
  const joined = await request(member, `/space-links/${token}/join`, {
    method: "POST",
  });

  expect(joined.status).toBe(200);

  return id;
};

const notificationActors = async (reader: Actor): Promise<string[]> => {
  const response = await request(reader, "/notifications");

  expect(response.status).toBe(200);

  const body = z
    .object({
      items: z.array(
        z.object({
          actor: z.object({ fullName: z.string() }).nullable(),
        }),
      ),
    })
    .parse(await response.json());

  return body.items.flatMap((item) =>
    item.actor === null ? [] : [item.actor.fullName],
  );
};

describe("a changed name, read live", () => {
  test("shows at once as the owner in another member's lists, as a comment's author and as a notification's actor", async () => {
    const owner = await signUp("Olga Owner");
    const member = await signUp("Mila Member");
    const documentId = await createDocument(owner);

    await share(documentId, member);

    const spaceId = await joinSpace(owner, member);

    const [row] = await database.client
      .select({ generation: documentModel.generation })
      .from(documentModel)
      .where(eq(documentModel.id, documentId));
    const thread = await request(owner, `/documents/${documentId}/comments`, {
      method: "POST",
      body: {
        requestId: crypto.randomUUID(),
        generation: row?.generation,
        anchor: { start: position(), end: position() },
        quote: "Launch",
        body: "Over to @Mila",
        mentions: [{ userId: member.id, start: 8, end: 13 }],
      },
    });

    expect(thread.status).toBe(201);
    await notificationProducer.settled();

    expect(await ownerInList(member, documentId)).toBe("Olga Owner");
    expect(await spaceOwner(member, spaceId)).toBe("Olga Owner");
    expect(await commentAuthors(member, documentId)).toEqual(["Olga Owner"]);
    // The mention and the space's access, both by the owner.
    expect(await notificationActors(member)).toEqual([
      "Olga Owner",
      "Olga Owner",
    ]);

    await rename(owner, "Olga Novak");

    expect(await ownerInList(member, documentId)).toBe("Olga Novak");
    expect(await spaceOwner(member, spaceId)).toBe("Olga Novak");
    expect(await commentAuthors(member, documentId)).toEqual(["Olga Novak"]);
    // The mention and the space's access, both by the owner.
    expect(await notificationActors(member)).toEqual([
      "Olga Novak",
      "Olga Novak",
    ]);
  });

  test("presence takes the name of the next collaboration ticket", async () => {
    const owner = await signUp("Olga Owner");
    const documentId = await createDocument(owner);
    const names: string[] = [];
    // The ticket store keeps the name the controller hands it; this fake
    // records it instead of opening a room.
    const collaborationService: Pick<CollaborationService, "issueTicket"> = {
      issueTicket: ({ userName }) => {
        names.push(userName);

        return Promise.resolve({
          access: "owner",
          expiresAt: new Date().toISOString(),
          generation: crypto.randomUUID(),
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          ticket: "fake",
          userId: owner.id,
        });
      },
    };
    const app = new Hono().route(
      "/documents",
      new CollaborationTicketController({ collaborationService, sessionPlugin })
        .routes,
    );
    const issue = async (): Promise<void> => {
      const response = await app.request(
        `/documents/${documentId}/collaboration-ticket`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${owner.token}`,
          },
          body: JSON.stringify({
            schemaVersion: getDocumentSchemaVersion(),
            protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          }),
        },
      );

      expect(response.status).toBe(200);
    };

    await issue();
    await rename(owner, "Olga Novak");
    await issue();

    expect(names).toEqual(["Olga Owner", "Olga Novak"]);
  });
});
