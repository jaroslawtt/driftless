import { type DocumentContent } from "@shared/index";
import {
  type DocumentNewObject,
  type DocumentObject,
} from "./libs/types/types";
import { type IEntity } from "~/libs/interfaces/interfaces";

type Saved = {
  archivedAt: Date | null;
  createdAt: Date;
  id: string;
  trashedAt: Date | null;
  updatedAt: Date;
  version: number;
};

type Constructor = DocumentNewObject & {
  // null until the repository has saved the document.
  saved: null | Saved;
};

class DocumentEntity implements IEntity<DocumentObject, DocumentNewObject> {
  private readonly content: DocumentContent;

  private readonly excerpt: string;

  private readonly ownerId: string;

  private readonly saved: null | Saved;

  private readonly title: string;

  private constructor({
    content,
    excerpt,
    ownerId,
    saved,
    title,
  }: Constructor) {
    this.content = content;
    this.excerpt = excerpt;
    this.ownerId = ownerId;
    this.saved = saved;
    this.title = title;
  }

  // A saved document, as the repository reads it back.
  public static initialize({
    archivedAt,
    content,
    createdAt,
    excerpt,
    id,
    ownerId,
    title,
    trashedAt,
    updatedAt,
    version,
  }: DocumentObject): DocumentEntity {
    return new DocumentEntity({
      content,
      excerpt,
      ownerId,
      saved: { archivedAt, createdAt, id, trashedAt, updatedAt, version },
      title,
    });
  }

  public static initializeNew({
    content,
    excerpt,
    ownerId,
    title,
  }: DocumentNewObject): DocumentEntity {
    return new DocumentEntity({
      content,
      excerpt,
      ownerId,
      saved: null,
      title,
    });
  }

  public toNewObject(): DocumentNewObject {
    return {
      content: this.content,
      excerpt: this.excerpt,
      ownerId: this.ownerId,
      title: this.title,
    };
  }

  public toObject(): DocumentObject {
    if (this.saved === null) {
      throw new Error(
        "DocumentEntity.toObject() needs a saved document: call it on the entity the repository returned.",
      );
    }

    return { ...this.toNewObject(), ...this.saved };
  }
}

export { DocumentEntity };
