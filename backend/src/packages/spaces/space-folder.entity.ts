import { type SpaceFolderDto } from "@shared/index";
import { type SpaceFolderObject } from "./libs/types/types";

class SpaceFolderEntity {
  private readonly folder: SpaceFolderObject;

  private constructor(folder: SpaceFolderObject) {
    this.folder = folder;
  }

  public static initialize(folder: SpaceFolderObject): SpaceFolderEntity {
    return new SpaceFolderEntity(folder);
  }

  public toDto(): SpaceFolderDto {
    const { createdAt, id, name, updatedAt } = this.folder;

    return {
      id,
      name,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
    };
  }

  public toObject(): SpaceFolderObject {
    return this.folder;
  }
}

export { SpaceFolderEntity };
