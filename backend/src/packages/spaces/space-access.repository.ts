import { DocumentRole, type DocumentRoleValue } from "@shared/index";
import { sql, type SQL } from "drizzle-orm";
import { type SpaceAccessChange } from "./libs/types/types";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

// The documents a recompute covers: all of a space's (a member joined, left
// or changed role), or the listed ones (documents moved in or out).
type RecomputeScope = { documentIds: readonly string[] } | { spaceId: string };

type RoleRow = {
  documentId: string;
  role: DocumentRoleValue;
  userId: string;
};

const idList = (ids: readonly string[]): SQL =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

// The covered documents, as a condition on `documents d`.
const wherePlace = (scope: RecomputeScope): SQL => {
  if ("spaceId" in scope) {
    return sql`d.space_id = ${scope.spaceId}::uuid`;
  }

  return sql`d.id in (${idList(scope.documentIds)})`;
};

// The same documents, as a condition on `document_members dm`. For listed
// documents the ids go straight to the primary key; going through
// `documents` made the planner read all of `document_members` once the
// statistics knew how large it was (bench:spaces, ticket result).
const whereMembers = (scope: RecomputeScope): SQL => {
  if ("spaceId" in scope) {
    return sql`dm.document_id in (select d.id from documents d where ${wherePlace(scope)})`;
  }

  return sql`dm.document_id in (${idList(scope.documentIds)})`;
};

// The recompute of `document_members` (ADR-0020, decision 1 and the section
// "Пересчёт"): one set of statements, never a loop over rows, that makes
// `space_role` of every row of the covered documents agree with
// `space_members`. A new row takes `history_floor = last_history_sequence + 1`
// of its document, an existing row keeps its own; a row with no source left
// is deleted, a row that has a direct role keeps it.
class SpaceAccessRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Locks the space's documents in id order, FOR KEY SHARE (ADR-0020,
  // "Какой замок на документах"): it waits for the writers of
  // `last_history_sequence` (history, a join by a document link, Trash:
  // FOR UPDATE) and not for the room's ordinary write, which takes the weaker
  // FOR NO KEY UPDATE. A separate statement before the writes, so the
  // statements that follow read what those writers committed.
  public async lockDocuments(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor.execute(
      sql`select id from documents where space_id = ${spaceId}::uuid order by id for key share`,
    );
  }

  // Brings the covered documents' space roles in line with the members of
  // the spaces they stand in, for every user or just `userId`. The caller
  // holds the locks of the ADR's order. Returns the pairs whose effective role
  // changed, for the listener after the commit.
  public async recompute(
    {
      scope,
      userId,
    }: {
      scope: RecomputeScope;
      userId?: string;
    },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceAccessChange[]> {
    if ("documentIds" in scope && scope.documentIds.length === 0) {
      return [];
    }

    const place = wherePlace(scope);
    const ofUser = (column: SQL): SQL =>
      userId === undefined ? sql`true` : sql`${column} = ${userId}::uuid`;

    // The rows as they are, locked in key order (the third and fourth steps
    // of the ADR's order), so the roles read here are the ones the statements
    // below change.
    const before = await executor.execute<RoleRow>(sql`
      select dm.document_id as "documentId", dm.user_id as "userId", dm.role
      from document_members dm
      where ${whereMembers(scope)}
        and ${ofUser(sql`dm.user_id`)}
      order by dm.document_id, dm.user_id
      for update
    `);

    await executor.execute(sql`
      insert into document_members as dm
        (document_id, user_id, role, direct_role, space_role, history_floor)
      select d.id, m.user_id, m.role, null, m.role, d.last_history_sequence + 1
      from documents d
      inner join space_members m on m.space_id = d.space_id
      where ${place} and ${ofUser(sql`m.user_id`)}
      order by d.id, m.user_id
      on conflict (document_id, user_id) do update
        set space_role = excluded.space_role,
          role = case
            when ${DocumentRole.EDITOR} in (dm.direct_role, excluded.space_role)
            then ${DocumentRole.EDITOR}
            else ${DocumentRole.VIEWER}
          end
        where dm.space_role is distinct from excluded.space_role
    `);

    const notMember = sql`not exists (
      select 1 from documents d2
      inner join space_members m on m.space_id = d2.space_id
      where d2.id = dm.document_id and m.user_id = dm.user_id
    )`;
    const covered = sql`dm.space_role is not null
      and ${whereMembers(scope)}
      and ${ofUser(sql`dm.user_id`)}
      and ${notMember}`;

    // A row with no direct role goes with its space role; one that has it
    // keeps it and its history floor.
    await executor.execute(
      sql`delete from document_members dm where dm.direct_role is null and ${covered}`,
    );
    await executor.execute(
      sql`update document_members dm set space_role = null, role = dm.direct_role where ${covered}`,
    );

    const after = await executor.execute<RoleRow>(sql`
      select dm.document_id as "documentId", dm.user_id as "userId", dm.role
      from document_members dm
      where ${whereMembers(scope)}
        and ${ofUser(sql`dm.user_id`)}
    `);

    return diffRoles(before, after);
  }
}

const keyOf = ({ documentId, userId }: RoleRow): string =>
  `${documentId}:${userId}`;

const diffRoles = (
  before: readonly RoleRow[],
  after: readonly RoleRow[],
): SpaceAccessChange[] => {
  const previous = new Map(before.map((row) => [keyOf(row), row]));
  const changes: SpaceAccessChange[] = [];

  for (const row of after) {
    const was = previous.get(keyOf(row));
    previous.delete(keyOf(row));

    // A role that stayed calls nobody (ADR-0020, decision 1).
    if (was?.role !== row.role) {
      changes.push({
        after: row.role,
        before: was?.role ?? null,
        documentId: row.documentId,
        userId: row.userId,
      });
    }
  }

  for (const row of previous.values()) {
    changes.push({
      after: null,
      before: row.role,
      documentId: row.documentId,
      userId: row.userId,
    });
  }

  return changes;
};

export { SpaceAccessRepository, type RecomputeScope };
