import {
  type DocumentCreateRequestDto,
  type DocumentResponseDto,
  type DocumentUpdateRequestDto,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentEntity } from "./document.entity";
import { type DocumentRepository } from "./document.repository";
import {
  DocumentNotFoundError,
  DocumentVersionConflictError,
} from "./libs/exceptions/exceptions";

type Constructor = {
  documentRepository: Pick<
    DocumentRepository,
    "create" | "findOwned" | "findOwnedVersion" | "updateIfVersion"
  >;
};

type OwnedDocument = {
  id: string;
  ownerId: string;
};

const toDocumentResponse = (document: DocumentEntity): DocumentResponseDto => {
  const { content, createdAt, id, title, updatedAt, version } =
    document.toObject();

  return {
    id,
    title,
    content,
    version,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
};

// What is stored for a request's title and content (ADR-0007, decision 4):
// the content rebuilt by sanitizeDocumentContent, which drops links whose
// href getLinkHref refuses, and the title from its first heading.
const toStored = ({ content, title }: DocumentCreateRequestDto) => {
  const sanitized = sanitizeDocumentContent(content);

  return {
    content: sanitized,
    title: getDocumentTitle({ content: sanitized, fallback: title }),
  };
};

// Documents of one owner (ADR-0007). Knows nothing about HTTP: a document
// the caller does not own rejects with DocumentNotFoundError, a stale
// version with DocumentVersionConflictError.
class DocumentService {
  private readonly documentRepository: Constructor["documentRepository"];

  public constructor({ documentRepository }: Constructor) {
    this.documentRepository = documentRepository;
  }

  public async create({
    ownerId,
    payload,
  }: {
    ownerId: string;
    payload: DocumentCreateRequestDto;
  }): Promise<DocumentResponseDto> {
    const document = await this.documentRepository.create(
      DocumentEntity.initializeNew({ ...toStored(payload), ownerId }),
    );

    return toDocumentResponse(document);
  }

  public async find(owned: OwnedDocument): Promise<DocumentResponseDto> {
    const document = await this.documentRepository.findOwned(owned);

    if (document === null) {
      throw new DocumentNotFoundError();
    }

    return toDocumentResponse(document);
  }

  public async update({
    payload,
    ...owned
  }: OwnedDocument & {
    payload: DocumentUpdateRequestDto;
  }): Promise<DocumentResponseDto> {
    const updated = await this.documentRepository.updateIfVersion({
      ...owned,
      ...toStored(payload),
      version: payload.version,
    });

    if (updated !== null) {
      return toDocumentResponse(updated);
    }

    // Nothing matched. The second query is scoped by owner too, so a foreign
    // id reads as missing and never as a conflict.
    const currentVersion =
      await this.documentRepository.findOwnedVersion(owned);

    if (currentVersion === null) {
      throw new DocumentNotFoundError();
    }

    throw new DocumentVersionConflictError({ currentVersion });
  }
}

export { DocumentService };
