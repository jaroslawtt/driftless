import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { documentModel } from "../documents/document.model";
import { SpaceFolderEntity } from "./space-folder.entity";
import { spaceFolderModel } from "./space-folder.model";
import { SpaceEntity } from "./space.entity";
import { spaceModel } from "./space.model";
import { type DatabaseExecutor } from "~/libs/packages/database/database";

const spaceColumns = {
  id: spaceModel.id,
  ownerId: spaceModel.ownerId,
  name: spaceModel.name,
  createdAt: spaceModel.createdAt,
  updatedAt: spaceModel.updatedAt,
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
      .returning(spaceColumns);

    if (!row) {
      throw new Error("Inserting a space returned no row.");
    }

    return SpaceEntity.initialize(row);
  }

  // The owner's spaces with their folders, oldest first.
  public async findOwned(
    ownerId: string,
    executor: DatabaseExecutor = this.client,
  ): Promise<SpaceEntity[]> {
    const spaces = await executor
      .select(spaceColumns)
      .from(spaceModel)
      .where(eq(spaceModel.ownerId, ownerId))
      .orderBy(asc(spaceModel.createdAt), asc(spaceModel.id));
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

  // The owner's space with its folders, or null when the caller does not
  // own it (someone else's, missing). With `lock` its row is held FOR UPDATE
  // until the transaction ends: the second lock of ADR-0020's order, under
  // which a space's folders and documents are counted.
  public async findOneOwned(
    { id, ownerId }: { id: string; ownerId: string },
    executor: DatabaseExecutor = this.client,
    { lock = false }: { lock?: boolean } = {},
  ): Promise<null | SpaceEntity> {
    const query = executor
      .select(spaceColumns)
      .from(spaceModel)
      .where(and(eq(spaceModel.id, id), eq(spaceModel.ownerId, ownerId)));
    const [space] = await (lock ? query.for("update") : query);

    if (space === undefined) {
      return null;
    }

    const folders = await executor
      .select(folderColumns)
      .from(spaceFolderModel)
      .where(eq(spaceFolderModel.spaceId, id))
      .orderBy(asc(spaceFolderModel.createdAt), asc(spaceFolderModel.id));

    return SpaceEntity.initialize(
      space,
      folders.map((folder) => SpaceFolderEntity.initialize(folder)),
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
