import { type DocumentContent } from "@shared/index";
import {
  type DocumentNewObject,
  type DocumentObject,
} from "./libs/types/types";
import { type IEntity } from "~/libs/interfaces/interfaces";

type Saved = {
  createdAt: Date;
  id: string;
  updatedAt: Date;
  version: number;
};

type Constructor = DocumentNewObject & {
  // null until the repository has saved the document.
  saved: null | Saved;
};

class DocumentEntity implements IEntity<DocumentObject, DocumentNewObject> {
  private readonly content: DocumentContent;

  private readonly ownerId: string;

  private readonly saved: null | Saved;

  private readonly title: string;

  private constructor({ content, ownerId, saved, title }: Constructor) {
    this.content = content;
    this.ownerId = ownerId;
    this.saved = saved;
    this.title = title;
  }

  // A saved document, as the repository reads it back.
  public static initialize({
    content,
    createdAt,
    id,
    ownerId,
    title,
    updatedAt,
    version,
  }: DocumentObject): DocumentEntity {
    return new DocumentEntity({
      content,
      ownerId,
      saved: { createdAt, id, updatedAt, version },
      title,
    });
  }

  public static initializeNew({
    content,
    ownerId,
    title,
  }: DocumentNewObject): DocumentEntity {
    return new DocumentEntity({ content, ownerId, saved: null, title });
  }

  public toNewObject(): DocumentNewObject {
    return { content: this.content, ownerId: this.ownerId, title: this.title };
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
