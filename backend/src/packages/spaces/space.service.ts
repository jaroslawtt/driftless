import {
  SpaceErrorCode,
  type SpaceDto,
  type SpaceFolderDto,
  type SpaceListResponseDto,
  SpaceRule,
} from "@shared/index";
import { SpaceError } from "./libs/exceptions/exceptions";
import { type SpaceRepository } from "./space.repository";
import { type Database } from "~/libs/packages/database/database";

type Constructor = {
  database: Pick<Database, "transaction">;
  spaceRepository: Pick<
    SpaceRepository,
    | "countDocuments"
    | "countFolders"
    | "countOwned"
    | "create"
    | "createFolder"
    | "delete"
    | "deleteFolder"
    | "findFolder"
    | "findOneOwned"
    | "findOwned"
    | "lockOwner"
    | "rename"
    | "renameFolder"
  >;
};

// Spaces and their folders for their owner (ADR-0020, decisions 2, 5, 6 and
// 7). Knows nothing about HTTP: a space, folder or id the caller does not own
// rejects with SpaceError "not-found" / "folder-not-found", a limit or a
// delete of a non-empty space with the 409 codes. Locks run in the order of
// the ADR: the owner's advisory lock (only a create counts under it), then the
// space's row FOR UPDATE, under which its folders and documents are counted.
class SpaceService {
  private readonly database: Constructor["database"];

  private readonly spaceRepository: Constructor["spaceRepository"];

  public constructor({ database, spaceRepository }: Constructor) {
    this.database = database;
    this.spaceRepository = spaceRepository;
  }

  public async list(ownerId: string): Promise<SpaceListResponseDto> {
    const spaces = await this.spaceRepository.findOwned(ownerId);

    return { spaces: spaces.map((space) => space.toDto()) };
  }

  public async create({
    name,
    ownerId,
  }: {
    name: string;
    ownerId: string;
  }): Promise<SpaceDto> {
    return await this.database.transaction(async (executor) => {
      await this.spaceRepository.lockOwner(ownerId, executor);

      if (
        (await this.spaceRepository.countOwned(ownerId, executor)) >=
        SpaceRule.SPACES_MAX
      ) {
        throw new SpaceError(SpaceErrorCode.SPACE_LIMIT);
      }

      const space = await this.spaceRepository.create(
        { name, ownerId },
        executor,
      );

      return space.toDto();
    });
  }

  public async rename({
    id,
    name,
    ownerId,
  }: {
    id: string;
    name: string;
    ownerId: string;
  }): Promise<SpaceDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id, ownerId }, executor);
      await this.spaceRepository.rename({ id, name }, executor);

      const space = await this.spaceRepository.findOneOwned(
        { id, ownerId },
        executor,
      );

      if (space === null) {
        throw new SpaceError("not-found");
      }

      return space.toDto();
    });
  }

  // Only an empty space: no document in any state (409 space-not-empty).
  // Its folders go by cascade; nothing is moved for the owner.
  public async delete({
    id,
    ownerId,
  }: {
    id: string;
    ownerId: string;
  }): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.lockSpace({ id, ownerId }, executor);

      if ((await this.spaceRepository.countDocuments(id, executor)) > 0) {
        throw new SpaceError(SpaceErrorCode.SPACE_NOT_EMPTY);
      }

      await this.spaceRepository.delete(id, executor);
    });
  }

  public async createFolder({
    name,
    ownerId,
    spaceId,
  }: {
    name: string;
    ownerId: string;
    spaceId: string;
  }): Promise<SpaceFolderDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);

      if (
        (await this.spaceRepository.countFolders(spaceId, executor)) >=
        SpaceRule.FOLDERS_MAX
      ) {
        throw new SpaceError(SpaceErrorCode.FOLDER_LIMIT);
      }

      const folder = await this.spaceRepository.createFolder(
        { name, spaceId },
        executor,
      );

      return folder.toDto();
    });
  }

  public async renameFolder({
    folderId,
    name,
    ownerId,
    spaceId,
  }: {
    folderId: string;
    name: string;
    ownerId: string;
    spaceId: string;
  }): Promise<SpaceFolderDto> {
    return await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);
      await this.requireFolder({ id: folderId, spaceId }, executor);

      const folder = await this.spaceRepository.renameFolder(
        { id: folderId, name },
        executor,
      );

      return folder.toDto();
    });
  }

  // The folder's documents go to the space's root in the same transaction.
  public async deleteFolder({
    folderId,
    ownerId,
    spaceId,
  }: {
    folderId: string;
    ownerId: string;
    spaceId: string;
  }): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.lockSpace({ id: spaceId, ownerId }, executor);
      await this.requireFolder({ id: folderId, spaceId }, executor);
      await this.spaceRepository.deleteFolder(
        { id: folderId, spaceId },
        executor,
      );
    });
  }

  // The caller's space, its row locked FOR UPDATE until the transaction ends;
  // "not-found" for anyone else's.
  private async lockSpace(
    { id, ownerId }: { id: string; ownerId: string },
    executor: Parameters<SpaceRepository["findOneOwned"]>[1],
  ): Promise<void> {
    const space = await this.spaceRepository.findOneOwned(
      { id, ownerId },
      executor,
      { lock: true },
    );

    if (space === null) {
      throw new SpaceError("not-found");
    }
  }

  private async requireFolder(
    { id, spaceId }: { id: string; spaceId: string },
    executor: Parameters<SpaceRepository["findOneOwned"]>[1],
  ): Promise<void> {
    if (
      (await this.spaceRepository.findFolder({ id, spaceId }, executor)) ===
      null
    ) {
      throw new SpaceError("folder-not-found");
    }
  }
}

export { SpaceService };
