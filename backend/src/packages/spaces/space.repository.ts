import {
  DocumentAccess,
  DocumentRole,
  type DocumentAccessValue,
  type DocumentRoleValue,
} from "@shared/index";
import { and, asc, count, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { documentModel } from "../documents/document.model";
import { userModel } from "../users/user.model";
import {
  type SpaceMemberObject,
  type SpaceObject,
  type SpaceShareLinkObject,
} from "./libs/types/types";
import { SpaceFolderEntity } from "./space-folder.entity";
import { spaceFolderModel } from "./space-folder.model";
import { spaceMemberModel } from "./space-member.model";
import { spaceShareLinkModel } from "./space-share-link.model";
import { SpaceEntity } from "./space.entity";
import { spaceModel } from "./space.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

const spaceColumns = {
  id: spaceModel.id,
  ownerId: spaceModel.ownerId,
  name: spaceModel.name,
  ownerFullName: userModel.fullName,
  createdAt: spaceModel.createdAt,
  updatedAt: spaceModel.updatedAt,
};

const linkColumns = {
  token: spaceShareLinkModel.token,
  role: spaceShareLinkModel.role,
};

// The caller's access to a space: the owner, or their member row's role.
const accessOf = (userId: string): SQL<DocumentAccessValue> => {
  return sql<DocumentAccessValue>`case when ${spaceModel.ownerId} = ${userId} then ${DocumentAccess.OWNER} else ${spaceMemberModel.role} end`;
};

const folderColumns = {
  id: spaceFolderModel.id,
  spaceId: spaceFolderModel.spaceId,
  name: spaceFolderModel.name,
  createdAt: spaceFolderModel.createdAt,
  updatedAt: spaceFolderModel.updatedAt,
};

// Every read and write of a space is scoped by its owner as well as by id
// (ADR-0020, decision 4): a space the caller does not own has no row for
// them. Each method takes the caller's transaction, so a service holds the
// ADR's locks across several calls.
class SpaceRepository {
  private readonly client: DatabaseExecutor;

  public constructor(client: DatabaseExecutor) {
    this.client = client;
  }

  // Serializes the count of an owner's spaces (ADR-0020, decision 5), the
  // first lock of a create: the space's row does not exist yet.
  public async lockOwner(
    ownerId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`spaces:${ownerId}`}, 0))`,
    );
  }

  public async countOwned(
    ownerId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(spaceModel)
      .where(eq(spaceModel.ownerId, ownerId));

    return row?.total ?? 0;
  }

  public async create(
    { name, ownerId }: { name: string; ownerId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceEntity> {
    const [row] = await executor
      .insert(spaceModel)
      .values({ name, ownerId })
      .returning({ id: spaceModel.id });

    const created = row
      ? await this.findOneOwned({ id: row.id, ownerId }, executor)
      : null;

    if (!created) {
      throw new Error("Inserting a space returned no row.");
    }

    return created;
  }

  // The spaces the user owns or is a member of, with their folders, oldest
  // first, each with the user's access (ADR-0020, decision 4). Members of a
  // space are never read here.
  public async findAccessible(
    userId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceEntity[]> {
    const spaces = await executor
      .select({ ...spaceColumns, access: accessOf(userId) })
      .from(spaceModel)
      .innerJoin(userModel, eq(userModel.id, spaceModel.ownerId))
      .leftJoin(
        spaceMemberModel,
        and(
          eq(spaceMemberModel.spaceId, spaceModel.id),
          eq(spaceMemberModel.userId, userId),
        ),
      )
      .where(
        or(eq(spaceModel.ownerId, userId), eq(spaceMemberModel.userId, userId)),
      )
      .orderBy(asc(spaceModel.createdAt), asc(spaceModel.id));

    return await this.withFolders(spaces, executor);
  }

  // The space with its folders when the user owns it or is a member, with
  // their access; null for anyone else (a missing id too). With `lock` its
  // row is held FOR UPDATE until the transaction ends.
  public async findAccessibleOne(
    { id, userId }: { id: string; userId: string },
    executor: DatabaseExecutor = this.client,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | SpaceEntity> {
    const query = executor
      .select({ ...spaceColumns, access: accessOf(userId) })
      .from(spaceModel)
      .innerJoin(userModel, eq(userModel.id, spaceModel.ownerId))
      .leftJoin(
        spaceMemberModel,
        and(
          eq(spaceMemberModel.spaceId, spaceModel.id),
          eq(spaceMemberModel.userId, userId),
        ),
      )
      .where(
        and(
          eq(spaceModel.id, id),
          or(
            eq(spaceModel.ownerId, userId),
            eq(spaceMemberModel.userId, userId),
          ),
        ),
      );
    const rows = await (lock ? query.for("update", { of: spaceModel }) : query);
    const [space] = await this.withFolders(rows, executor);

    return space ?? null;
  }

  // The owner's space with its folders, or null when the caller does not
  // own it (someone else's, missing, a member's). With `lock` its row is
  // held FOR UPDATE until the transaction ends: the second lock of
  // ADR-0020's order, under which a space's folders and documents are
  // counted.
  public async findOneOwned(
    { id, ownerId }: { id: string; ownerId: string },
    executor: DatabaseExecutor = this.client,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | SpaceEntity> {
    const query = executor
      .select({
        ...spaceColumns,
        access: sql<DocumentAccessValue>`${DocumentAccess.OWNER}`,
      })
      .from(spaceModel)
      .innerJoin(userModel, eq(userModel.id, spaceModel.ownerId))
      .where(and(eq(spaceModel.id, id), eq(spaceModel.ownerId, ownerId)));
    const rows = await (lock ? query.for("update", { of: spaceModel }) : query);
    const [space] = await this.withFolders(rows, executor);

    return space ?? null;
  }

  // Locks the owner's spaces among `ids` FOR UPDATE in id order (ADR-0020's
  // second lock, for a move between two spaces: the source and the target
  // together, so two moves never wait for each other in opposite orders).
  // Returns the ids found; one the owner does not own is not among them.
  public async lockOwned(
    { ids, ownerId }: { ids: readonly string[]; ownerId: string },
    executor: DatabaseExecutor,
  ): Promise<string[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await executor
      .select({ id: spaceModel.id })
      .from(spaceModel)
      .where(
        and(inArray(spaceModel.id, [...ids]), eq(spaceModel.ownerId, ownerId)),
      )
      .orderBy(asc(spaceModel.id))
      .for("update");

    return rows.map(({ id }) => id);
  }

  public async findLink(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<null | SpaceShareLinkObject> {
    const [row] = await executor
      .select(linkColumns)
      .from(spaceShareLinkModel)
      .where(eq(spaceShareLinkModel.spaceId, spaceId));

    return row ?? null;
  }

  // Creates the link with `token`, or changes the role of the one there and
  // keeps its token. One statement, so two owner tabs cannot make two links.
  public async upsertLink(
    {
      role,
      spaceId,
      token,
    }: { role: DocumentRoleValue; spaceId: string; token: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceShareLinkObject> {
    const [row] = await executor
      .insert(spaceShareLinkModel)
      .values({ role, spaceId, token })
      .onConflictDoUpdate({
        target: spaceShareLinkModel.spaceId,
        set: { role },
      })
      .returning(linkColumns);

    if (!row) {
      throw new Error("Upserting a space link returned no row.");
    }

    return row;
  }

  public async replaceToken(
    { spaceId, token }: { spaceId: string; token: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | SpaceShareLinkObject> {
    const [row] = await executor
      .update(spaceShareLinkModel)
      .set({ token })
      .where(eq(spaceShareLinkModel.spaceId, spaceId))
      .returning(linkColumns);

    return row ?? null;
  }

  public async deleteLink(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .delete(spaceShareLinkModel)
      .where(eq(spaceShareLinkModel.spaceId, spaceId));
  }

  // The space a token opens and its owner, with the link's role, the space's
  // row locked FOR UPDATE when `lock` (the join's second lock); null for an
  // unknown token. Never reads a member.
  public async findLinkSpace(
    token: string,
    executor: DatabaseExecutor = this.client,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | {
    ownerId: string;
    role: DocumentRoleValue;
    spaceId: string;
  }> {
    const query = executor
      .select({
        ownerId: spaceModel.ownerId,
        role: spaceShareLinkModel.role,
        spaceId: spaceModel.id,
      })
      .from(spaceShareLinkModel)
      .innerJoin(spaceModel, eq(spaceModel.id, spaceShareLinkModel.spaceId))
      .where(eq(spaceShareLinkModel.token, token));
    const [row] = await (lock
      ? query.for("update", { of: spaceModel })
      : query);

    return row ?? null;
  }

  // The members in the order they joined, with their emails: the owner's
  // view only (ADR-0020, "Что видит кто").
  public async findMembers(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceMemberObject[]> {
    return await executor
      .select({
        email: userModel.email,
        joinedAt: spaceMemberModel.createdAt,
        role: spaceMemberModel.role,
        userId: spaceMemberModel.userId,
      })
      .from(spaceMemberModel)
      .innerJoin(userModel, eq(userModel.id, spaceMemberModel.userId))
      .where(eq(spaceMemberModel.spaceId, spaceId))
      .orderBy(asc(spaceMemberModel.createdAt), asc(spaceMemberModel.userId));
  }

  public async countMembers(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(spaceMemberModel)
      .where(eq(spaceMemberModel.spaceId, spaceId));

    return row?.total ?? 0;
  }

  public async findMemberRole(
    { spaceId, userId }: { spaceId: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<DocumentRoleValue | null> {
    const [row] = await executor
      .select({ role: spaceMemberModel.role })
      .from(spaceMemberModel)
      .where(
        and(
          eq(spaceMemberModel.spaceId, spaceId),
          eq(spaceMemberModel.userId, userId),
        ),
      );

    return row?.role ?? null;
  }

  // The user's membership with the higher of the new role and the one held:
  // a link never lowers a role (ADR-0020, decision 4). One statement.
  public async upsertMember(
    {
      role,
      spaceId,
      userId,
    }: { role: DocumentRoleValue; spaceId: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<DocumentRoleValue> {
    const [row] = await executor
      .insert(spaceMemberModel)
      .values({ role, spaceId, userId })
      .onConflictDoUpdate({
        target: [spaceMemberModel.spaceId, spaceMemberModel.userId],
        set: {
          role: sql`case when ${spaceMemberModel.role} = ${DocumentRole.EDITOR} or excluded.role = ${DocumentRole.EDITOR} then ${DocumentRole.EDITOR} else ${DocumentRole.VIEWER} end`,
        },
      })
      .returning({ role: spaceMemberModel.role });

    if (!row) {
      throw new Error("Upserting a space member returned no row.");
    }

    return row.role;
  }

  // The member with the new role, or false when the user is not a member.
  public async updateMemberRole(
    {
      role,
      spaceId,
      userId,
    }: { role: DocumentRoleValue; spaceId: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceMemberObject | null> {
    const [row] = await executor
      .update(spaceMemberModel)
      .set({ role })
      .from(userModel)
      .where(
        and(
          eq(spaceMemberModel.spaceId, spaceId),
          eq(spaceMemberModel.userId, userId),
          eq(userModel.id, spaceMemberModel.userId),
        ),
      )
      .returning({
        email: userModel.email,
        joinedAt: spaceMemberModel.createdAt,
        role: spaceMemberModel.role,
        userId: spaceMemberModel.userId,
      });

    return row ?? null;
  }

  // True when the user was a member.
  public async deleteMember(
    { spaceId, userId }: { spaceId: string; userId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<boolean> {
    const rows = await executor
      .delete(spaceMemberModel)
      .where(
        and(
          eq(spaceMemberModel.spaceId, spaceId),
          eq(spaceMemberModel.userId, userId),
        ),
      )
      .returning({ userId: spaceMemberModel.userId });

    return rows.length > 0;
  }

  private async withFolders(
    spaces: readonly SpaceObject[],
    executor: DatabaseExecutor,
  ): Promise<SpaceEntity[]> {
    const folders =
      spaces.length === 0
        ? []
        : await executor
            .select(folderColumns)
            .from(spaceFolderModel)
            .where(
              inArray(
                spaceFolderModel.spaceId,
                spaces.map(({ id }) => id),
              ),
            )
            .orderBy(asc(spaceFolderModel.createdAt), asc(spaceFolderModel.id));

    return spaces.map((space) =>
      SpaceEntity.initialize(
        space,
        folders
          .filter(({ spaceId }) => spaceId === space.id)
          .map((folder) => SpaceFolderEntity.initialize(folder)),
      ),
    );
  }

  public async rename(
    { id, name }: { id: string; name: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .update(spaceModel)
      .set({ name, updatedAt: sql`now()` })
      .where(eq(spaceModel.id, id));
  }

  // Documents in any state, Trash and archive included: each has access rows
  // (ADR-0020, decision 5).
  public async countDocuments(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(documentModel)
      .where(eq(documentModel.spaceId, spaceId));

    return row?.total ?? 0;
  }

  // Folders and members go by cascade.
  public async delete(
    id: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor.delete(spaceModel).where(eq(spaceModel.id, id));
  }

  public async countFolders(
    spaceId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<number> {
    const [row] = await executor
      .select({ total: count() })
      .from(spaceFolderModel)
      .where(eq(spaceFolderModel.spaceId, spaceId));

    return row?.total ?? 0;
  }

  public async createFolder(
    { name, spaceId }: { name: string; spaceId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceFolderEntity> {
    const [row] = await executor
      .insert(spaceFolderModel)
      .values({ name, spaceId })
      .returning(folderColumns);

    if (!row) {
      throw new Error("Inserting a folder returned no row.");
    }

    return SpaceFolderEntity.initialize(row);
  }

  // The folder when it lies in this space, else null: a folder of another
  // space is no folder here.
  public async findFolder(
    { id, spaceId }: { id: string; spaceId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | SpaceFolderEntity> {
    const [row] = await executor
      .select(folderColumns)
      .from(spaceFolderModel)
      .where(
        and(eq(spaceFolderModel.id, id), eq(spaceFolderModel.spaceId, spaceId)),
      );

    return row === undefined ? null : SpaceFolderEntity.initialize(row);
  }

  public async renameFolder(
    { id, name }: { id: string; name: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceFolderEntity> {
    const [row] = await executor
      .update(spaceFolderModel)
      .set({ name, updatedAt: sql`now()` })
      .where(eq(spaceFolderModel.id, id))
      .returning(folderColumns);

    if (!row) {
      throw new Error("Renaming a folder returned no row.");
    }

    return SpaceFolderEntity.initialize(row);
  }

  // The folder's documents go to the root of the space, then the folder goes
  // (ADR-0020, decision 3): no document is left pointing at it. Access does
  // not change, so no recompute.
  public async deleteFolder(
    { id, spaceId }: { id: string; spaceId: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<void> {
    await executor
      .update(documentModel)
      .set({ folderId: null })
      .where(
        and(eq(documentModel.folderId, id), eq(documentModel.spaceId, spaceId)),
      );
    await executor
      .delete(spaceFolderModel)
      .where(
        and(eq(spaceFolderModel.id, id), eq(spaceFolderModel.spaceId, spaceId)),
      );
  }
}

export { SpaceRepository };
