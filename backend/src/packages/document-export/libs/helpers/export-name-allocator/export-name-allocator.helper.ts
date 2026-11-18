import { allocateExportName } from "@shared/index";
import { type PlannedDocument } from "../create-export-set-source/create-export-set-source.helper";

// Names of the files and directories of one archive, made from cleaned
// titles and never from anything the client sent (ADR-0025, decision 6): a
// repeat in one directory is "Plan (2)", compared without case.
class ExportNameAllocator {
  private readonly directories = new Map<string, string>();

  private readonly extension: string;

  private readonly taken = new Map<string, Set<string>>();

  public constructor(extension: string) {
    this.extension = extension;
  }

  // The directory `name` inside `parent` (a path with its trailing slash, or
  // "" for the root), the same one for the same `key` (a space or a folder
  // id).
  public directory(parent: string, name: string, key: string): string {
    const known = this.directories.get(key);

    if (known !== undefined) {
      return known;
    }

    const path = `${parent}${allocateExportName({
      taken: this.takenIn(parent),
      title: name,
    })}/`;

    this.directories.set(key, path);

    return path;
  }

  // The file of a document in `directory`.
  public place(
    directory: string,
    { id, title }: { id: string; title: string },
  ): PlannedDocument {
    return {
      id,
      directory,
      fileName: allocateExportName({
        taken: this.takenIn(directory),
        title,
        extension: this.extension,
      }),
    };
  }

  // Names the archive writes itself (`Archive`, `Trash`) that no other
  // directory may take.
  public reserve(directory: string, names: readonly string[]): void {
    for (const name of names) {
      this.takenIn(directory).add(name.toLowerCase());
    }
  }

  private takenIn(directory: string): Set<string> {
    const known = this.taken.get(directory);

    if (known !== undefined) {
      return known;
    }

    const created = new Set<string>();

    this.taken.set(directory, created);

    return created;
  }
}

export { ExportNameAllocator };
