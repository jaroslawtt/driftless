import { type DocumentContent, SpaceRule } from "@shared/index";
import { eq, like, sql } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { collaborationRooms } from "~/packages/collaboration/collaboration";
import { documentModel } from "~/packages/documents/document.model";
import {
  DocumentRepository,
  documentService,
} from "~/packages/documents/documents";
import { spaceMemberModel } from "~/packages/spaces/space-member.model";
import { spaceModel } from "~/packages/spaces/space.model";
import { spaceAccessService, spaceService } from "~/packages/spaces/spaces";
import { userModel } from "~/packages/users/user.model";

// Cost of space access (ADR-0020, "Пересчёт, блокировки и замер"; ticket
// spaces/03). Not part of `bun test`:
// `pnpm --filter @driftless/backend bench:spaces`, on the TEST database (the
// package script sets DATABASE_URL to it). One space of SpaceRule.DOCUMENTS_MAX
// documents and SpaceRule.MEMBERS_MAX members, timed:
//  1. the 50th member's join and removal (one transaction each, the recompute
//     included), with the number of `document_members` rows written;
//  2. a move of 50 documents into and out of the space with all members;
//  3. the latency of the room's ordinary write (`saveCollaborationState`) of a
//     document in the space while the join and removal run, against the same
//     write alone, and of the first write of an opened room
//     (`ensureBaseline`, FOR UPDATE on the row), which waits for the recompute;
//  4. 2000 calls of the room registry's `onRoleChanged` (the listener after
//     the commit);
//  5. GET /documents?space= over the space, for its owner and for a member,
//     with the plan of the member's query.
// The script's users carry the email prefix `bench-spaces-<run>-` and are the
// only rows it deletes (spaces, documents and members go by cascade).

if (!process.env["DATABASE_URL"]?.endsWith("_test"))
  throw new Error("DATABASE_URL must name a database ending in _test");

const RUN = crypto.randomUUID().slice(0, 8);
const PREFIX = `bench-spaces-${RUN}-`;
const MOVE_SIZE = 50;
const ROUNDS = 20;

const content: DocumentContent = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Bench" }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "Body of a bench document." }],
    },
  ],
};

const percentile = (values: number[], fraction: number): number => {
  const sorted = values.toSorted((a, b) => a - b);

  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const summary = (samples: number[]): string =>
  `median ${percentile(samples, 0.5).toFixed(1)} ms, p95 ${percentile(samples, 0.95).toFixed(1)} ms, max ${Math.max(...samples).toFixed(1)} ms (n=${samples.length})`;

const timed = async (action: () => Promise<unknown>): Promise<number> => {
  const started = performance.now();
  await action();

  return performance.now() - started;
};

const countRows = async (spaceId: string): Promise<number> => {
  const [row] = await database.client.execute<{ total: number }>(
    sql`select count(*)::int as total from document_members dm join documents d on d.id = dm.document_id where d.space_id = ${spaceId}::uuid`,
  );

  return row?.total ?? 0;
};

const insertUsers = async (count: number, label: string): Promise<string[]> => {
  const rows = await database.client
    .insert(userModel)
    .values(
      Array.from({ length: count }, (_, index) => ({
        email: `${PREFIX}${label}-${index}@example.com`,
        fullName: "Bench",
        passwordHash: "not-a-hash",
      })),
    )
    .returning({ id: userModel.id });

  return rows.map(({ id }) => id);
};

const insertDocuments = async (
  ownerId: string,
  count: number,
  spaceId: null | string,
): Promise<string[]> => {
  const ids: string[] = [];

  for (let start = 0; start < count; start += 500) {
    const batch = await database.client
      .insert(documentModel)
      .values(
        Array.from({ length: Math.min(500, count - start) }, (_, index) => ({
          ownerId,
          title: `Bench ${start + index}`,
          content,
          spaceId,
        })),
      )
      .returning({ id: documentModel.id });

    ids.push(...batch.map(({ id }) => id));
  }

  return ids;
};

const explain = async (query: ReturnType<typeof sql>): Promise<string[]> => {
  const rows = await database.client.execute<Record<string, string>>(query);

  return rows.map((row) => Object.values(row)[0] ?? "");
};

const NOOP = {
  onMemberRemoved: () => {},
  onRoleChanged: () => {},
};

const run = async (): Promise<void> => {
  const [ownerId] = await insertUsers(1, "owner");
  const memberIds = await insertUsers(SpaceRule.MEMBERS_MAX, "member");
  const [joinerId, ...others] = memberIds as [string, ...string[]];

  if (ownerId === undefined) throw new Error("No owner.");

  // The listener is silent while the transactions are timed: its own cost is
  // measured on its own, with the room registry.
  spaceAccessService.setAccessListener(NOOP);

  const [space] = await database.client
    .insert(spaceModel)
    .values({ name: "Bench", ownerId })
    .returning({ id: spaceModel.id });
  const spaceId = space?.id;

  if (spaceId === undefined) throw new Error("No space.");

  // The space holds DOCUMENTS_MAX - MOVE_SIZE documents; the moves bring it to
  // the limit. 49 members already have their rows (one recompute for all,
  // timed as the cost of a first fill).
  const inside = await insertDocuments(
    ownerId,
    SpaceRule.DOCUMENTS_MAX - MOVE_SIZE,
    spaceId,
  );
  const outside = await insertDocuments(ownerId, MOVE_SIZE, null);

  await database.client
    .insert(spaceMemberModel)
    .values(
      others.map((userId) => ({ role: "viewer" as const, spaceId, userId })),
    );

  // Fresh bulk inserts have no statistics yet; the planner would choose its
  // plans blind for the first seconds, which no steady-state join sees.
  await database.client.execute(
    sql`analyze documents, document_members, space_members`,
  );

  // One recompute per member (the statements a join runs), as the setup.
  const filled = await timed(async () => {
    for (const userId of others) {
      await database.client.transaction(async (executor) => {
        await spaceAccessService.recomputeSpace({ spaceId, userId }, executor);
      });
    }
  });

  console.log(
    `\nspace ${spaceId}: ${inside.length} documents + ${outside.length} to move, ${others.length} members with rows (${await countRows(spaceId)} document_members rows); filling them took ${filled.toFixed(0)} ms in all`,
  );

  // 2. Moves of MOVE_SIZE documents with 49 members (50 once the joiner is in
  // the space, measured later on the full space).
  const moveIn: number[] = [];
  const moveOut: number[] = [];

  for (let round = 0; round < ROUNDS; round += 1) {
    moveIn.push(
      await timed(
        async () =>
          await documentService.move({
            folderId: null,
            ids: outside,
            spaceId,
            userId: ownerId,
          }),
      ),
    );
    moveOut.push(
      await timed(
        async () =>
          await documentService.move({
            folderId: null,
            ids: outside,
            spaceId: null,
            userId: ownerId,
          }),
      ),
    );
  }

  console.log(
    `move of ${MOVE_SIZE} documents into the space (${others.length} members, ${MOVE_SIZE * others.length} rows): ${summary(moveIn)}`,
  );
  console.log(
    `move of ${MOVE_SIZE} documents out of the space: ${summary(moveOut)}`,
  );

  // The space at the limit, the 50th member joining by the link.
  await documentService.move({
    folderId: null,
    ids: outside,
    spaceId,
    userId: ownerId,
  });

  const link = await spaceService.setLink({
    role: "viewer",
    spaceId,
    userId: ownerId,
  });
  const join = async (): Promise<void> => {
    await spaceService.join({ token: link.token, userId: joinerId });
  };
  const leave = async (): Promise<void> => {
    await spaceService.deleteMember({
      memberId: joinerId,
      spaceId,
      userId: ownerId,
    });
  };

  const joins: number[] = [];
  const leaves: number[] = [];
  let joinRows = 0;

  for (let round = 0; round < ROUNDS; round += 1) {
    joins.push(await timed(join));
    joinRows = await countJoinerRows(spaceId, joinerId);
    leaves.push(await timed(leave));
  }

  console.log(
    `join of the ${SpaceRule.MEMBERS_MAX}th member to ${SpaceRule.DOCUMENTS_MAX} documents (${joinRows} document_members rows written): ${summary(joins)}`,
  );
  console.log(`removal of that member: ${summary(leaves)}`);
  console.log(
    `rows in the space now: ${await countRows(spaceId)} (join leaves the member out here)`,
  );

  // 3. The room's write while a recompute runs.
  const documents = new DocumentRepository(database.client);
  const [target] = inside;

  if (target === undefined) throw new Error("No document.");

  const [{ generation = "" } = {}] = await database.client
    .select({ generation: documentModel.generation })
    .from(documentModel)
    .where(eq(documentModel.id, target));
  const save = async (id: string, ensureBaseline: boolean): Promise<void> => {
    await documents.saveCollaborationState({
      content,
      ensureBaseline,
      excerpt: "",
      generation,
      id,
      initialVersion: null,
      state: new Uint8Array([1, 2, 3]),
      title: "Bench",
      updatedAt: new Date(),
    });
  };

  const alone: number[] = [];

  for (let index = 0; index < 200; index += 1) {
    alone.push(await timed(async () => await save(target, false)));
  }

  const during: number[] = [];
  let stop = false;
  const writer = (async () => {
    while (!stop) {
      during.push(await timed(async () => await save(target, false)));
    }
  })();

  for (let round = 0; round < ROUNDS; round += 1) {
    await join();
    await leave();
  }

  stop = true;
  await writer;

  console.log(`room write alone: ${summary(alone)}`);
  console.log(
    `room write while the join/removal recompute runs (${ROUNDS} rounds, ${(joins.reduce((a, b) => a + b, 0) / joins.length).toFixed(0)} ms each): ${summary(during)}`,
  );

  // First write of an opened room: FOR UPDATE on the row, so it waits for
  // the recompute's FOR KEY SHARE. A document of the space each time.
  const firstAlone: number[] = [];
  const firstDuring: number[] = [];
  const firstWaited: number[] = [];
  const pool = inside.slice(1);

  for (let round = 0; round < ROUNDS; round += 1) {
    const idle = pool[round * 2];
    const busy = pool[round * 2 + 1];

    if (idle === undefined || busy === undefined) break;

    firstAlone.push(await timed(async () => await save(idle, true)));

    const recompute = timed(join);

    await new Promise((resolve) => setTimeout(resolve, 15));

    const started = performance.now();
    const saved = await timed(async () => await save(busy, true));

    firstDuring.push(saved);
    firstWaited.push(performance.now() - started);
    await recompute;
    await leave();
  }

  console.log(`first write of an opened room alone: ${summary(firstAlone)}`);
  console.log(
    `first write of an opened room (FOR UPDATE) started 15 ms into a join: ${summary(firstDuring)}`,
  );

  // 4. The listener after the commit: the real room registry, no connection.
  const told = await timed(async () => {
    for (const id of inside) {
      collaborationRooms.onRoleChanged({
        documentId: id,
        role: "viewer",
        userId: joinerId,
      });
    }
  });

  console.log(
    `${inside.length} calls of the room registry's onRoleChanged: ${told.toFixed(1)} ms`,
  );

  // 5. The list of the space's documents.
  await join();

  const ownerToken = await signInToken(ownerId);
  const joinerToken = await signInToken(joinerId);
  const list = async (token: string): Promise<void> => {
    const response = await serverApp.app.request(
      `/documents?space=${spaceId}&pageSize=24`,
      { headers: { authorization: `Bearer ${token}` } },
    );

    if (response.status !== 200) throw new Error(`List ${response.status}`);
    await response.json();
  };
  const ownerList: number[] = [];
  const memberList: number[] = [];

  for (let round = 0; round < ROUNDS; round += 1) {
    ownerList.push(await timed(async () => await list(ownerToken)));
    memberList.push(await timed(async () => await list(joinerToken)));
  }

  console.log(`GET /documents?space= as the owner: ${summary(ownerList)}`);
  console.log(`GET /documents?space= as a member: ${summary(memberList)}`);
  console.log(
    "plan of the member's page (EXPLAIN):",
    (
      await explain(sql`explain
        select d.id from documents d
        left join document_members dm on dm.document_id = d.id and dm.user_id = ${joinerId}::uuid
        where d.space_id = ${spaceId}::uuid
          and d.archived_at is null and d.trashed_at is null
          and (d.owner_id = ${joinerId}::uuid or dm.user_id is not null)
        order by d.updated_at desc, d.id desc limit 24`)
    ).join("\n  "),
  );
};

const countJoinerRows = async (
  spaceId: string,
  userId: string,
): Promise<number> => {
  const [row] = await database.client.execute<{ total: number }>(
    sql`select count(*)::int as total from document_members dm join documents d on d.id = dm.document_id where d.space_id = ${spaceId}::uuid and dm.user_id = ${userId}::uuid`,
  );

  return row?.total ?? 0;
};

// A session for a user the script inserted: the real sign-in needs the
// password's hash, so the session row is made through the service.
const signInToken = async (userId: string): Promise<string> => {
  const { sessionService } = await import("~/packages/sessions/sessions");
  const session = await sessionService.create(userId);

  return session.token;
};

try {
  await run();
} finally {
  await database.client
    .delete(userModel)
    .where(like(userModel.email, `${PREFIX}%`));
  await database.close();
}
