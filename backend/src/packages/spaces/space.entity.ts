import { type SpaceDto } from "@shared/index";
import { type SpaceObject } from "./libs/types/types";
import { type SpaceFolderEntity } from "./space-folder.entity";

type Constructor = {
  folders: readonly SpaceFolderEntity[];
  space: SpaceObject;
};

class SpaceEntity {
  private readonly folders: readonly SpaceFolderEntity[];

  private readonly space: SpaceObject;

  private constructor({ folders, space }: Constructor) {
    this.folders = folders;
    this.space = space;
  }

  public static initialize(
    space: SpaceObject,
    folders: readonly SpaceFolderEntity[] = [],
  ): SpaceEntity {
    return new SpaceEntity({ folders, space });
  }

  public toDto(): SpaceDto {
    const { access, createdAt, id, name, ownerFullName, updatedAt } =
      this.space;

    return {
      id,
      name,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      access,
      owner: { fullName: ownerFullName },
      folders: this.folders.map((folder) => folder.toDto()),
    };
  }

  public toObject(): SpaceObject {
    return this.space;
  }
}

export { SpaceEntity };
