import {
  type DocumentCreateRequestDto,
  type DocumentListQueryDto,
  type DocumentListResponseDto,
  type DocumentResponseDto,
  type DocumentSummaryDto,
  type DocumentUpdateRequestDto,
  getDocumentExcerpt,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentEntity } from "./document.entity";
import { type DocumentRepository } from "./document.repository";
import {
  DocumentNotFoundError,
  DocumentVersionConflictError,
} from "./libs/exceptions/exceptions";
import { type DocumentSummaryObject } from "./libs/types/types";
import { type Database } from "~/libs/packages/database/database";

type Constructor = {
  database: Pick<Database, "transaction">;
  documentRepository: Pick<
    DocumentRepository,
    | "countOwned"
    | "create"
    | "findOwned"
    | "findOwnedPage"
    | "findOwnedVersion"
    | "updateIfVersion"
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

// A list row as the API sends it: ISO dates, the stored excerpt.
const toDocumentSummary = ({
  createdAt,
  updatedAt,
  ...summary
}: DocumentSummaryObject): DocumentSummaryDto => {
  return {
    ...summary,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
};

// What is stored for a request's title and content (ADR-0007, decision 4):
// the content rebuilt by sanitizeDocumentContent, which drops links whose
// href getLinkHref refuses, the title from its first heading and the
// excerpt a list shows from the text after it.
const toStored = ({ content, title }: DocumentCreateRequestDto) => {
  const sanitized = sanitizeDocumentContent(content);

  return {
    content: sanitized,
    excerpt: getDocumentExcerpt(sanitized),
    title: getDocumentTitle({ content: sanitized, fallback: title }),
  };
};

// Documents of one owner (ADR-0007). Knows nothing about HTTP: a document
// the caller does not own rejects with DocumentNotFoundError, a stale
// version with DocumentVersionConflictError.
class DocumentService {
  private readonly database: Constructor["database"];

  private readonly documentRepository: Constructor["documentRepository"];

  public constructor({ database, documentRepository }: Constructor) {
    this.database = database;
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

  public async findAll({
    ownerId,
    page,
    pageSize,
  }: DocumentListQueryDto & {
    ownerId: string;
  }): Promise<DocumentListResponseDto> {
    // One read-only REPEATABLE READ transaction: the page and the total come
    // from one snapshot, so a save or create between the two queries cannot
    // make them disagree. A single query with count(*) over () would lose
    // the total on a page past the end, where no row comes back.
    const [documents, total] = await this.database.transaction(
      async (executor) => {
        const rows = await this.documentRepository.findOwnedPage(
          { limit: pageSize, offset: (page - 1) * pageSize, ownerId },
          executor,
        );

        return [
          rows,
          await this.documentRepository.countOwned(ownerId, executor),
        ] as const;
      },
      { accessMode: "read only", isolationLevel: "repeatable read" },
    );

    return {
      items: documents.map((document) => toDocumentSummary(document)),
      total,
      page,
      pageSize,
    };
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
