import {
  type AccountPublicationsResponseDto,
  type DocumentContent,
  type DocumentPublicationDto,
  DEFAULT_DOCUMENT_TITLE,
  documentContentValidationSchema,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "@shared/index";
import { type DocumentPublicationRepository } from "./document-publication.repository";
import {
  type DocumentPublicationObject,
  type PublishableDocument,
} from "./libs/types/types";
import { canonicalJson, hashCanonicalJson } from "~/libs/helpers/helpers";
import {
  type Database,
  type DatabaseExecutor,
} from "~/libs/packages/database/database";
import {
  RateLimitedError,
  type RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";
import { type Token } from "~/libs/packages/token/token";
import { type DocumentService } from "~/packages/documents/documents";
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
} from "~/packages/documents/libs/exceptions/exceptions";

type Constructor = {
  database: Pick<Database, "transaction">;
  documentPublicationRepository: Pick<
    DocumentPublicationRepository,
    "delete" | "find" | "findDocument" | "findOwned" | "upsert"
  >;
  documentService: Pick<DocumentService, "findLive">;
  // The PUT and DELETE bucket of a user (ADR-0029, decision 8).
  limiter: Pick<RateLimiter, "retryAfterSeconds" | "take">;
  token: Pick<Token, "generate">;
};

type OwnedDocument = {
  documentId: string;
  userId: string;
};

const toDto = (
  publication: DocumentPublicationObject,
  isCurrent: boolean,
): DocumentPublicationDto => ({
  token: publication.token,
  publishedAt: publication.publishedAt.toISOString(),
  updatedAt: publication.updatedAt.toISOString(),
  isCurrent,
});

const hashOf = (content: DocumentContent): string =>
  hashCanonicalJson(canonicalJson(content));

// The owner's web publication of a document (ADR-0029). Knows nothing about
// HTTP. Every method is the owner's alone and answers the access rules of
// ADR-0008: no access is DocumentNotFoundError, a member
// DocumentForbiddenError, a document in Trash DocumentNotFoundError (archive
// is no obstacle). The write limiter is spent after those checks. Logs: this
// service writes none, so no token can reach one.
class DocumentPublicationService {
  private readonly database: Constructor["database"];

  private readonly documentPublicationRepository: Constructor["documentPublicationRepository"];

  private readonly documentService: Constructor["documentService"];

  private readonly limiter: Constructor["limiter"];

  private readonly token: Constructor["token"];

  public constructor({
    database,
    documentPublicationRepository,
    documentService,
    limiter,
    token,
  }: Constructor) {
    this.database = database;
    this.documentPublicationRepository = documentPublicationRepository;
    this.documentService = documentService;
    this.limiter = limiter;
    this.token = token;
  }

  // `isCurrent`: whether the snapshot equals the document now, as an open
  // room holds it, else as it is stored.
  public async find(
    owned: OwnedDocument,
  ): Promise<DocumentPublicationDto | null> {
    return await this.database.transaction(async (executor) => {
      const document = await this.readOwned(owned, executor);
      const publication = await this.documentPublicationRepository.find(
        owned.documentId,
        executor,
      );

      if (publication === null) {
        return null;
      }

      return toDto(
        publication,
        publication.contentHash ===
          hashOf(this.currentContent(owned.documentId, document)),
      );
    });
  }

  // Creates the publication with a new token, or replaces the snapshot of an
  // existing one and keeps its token. The document is read FOR KEY SHARE in
  // the same transaction as the write, so a move to Trash (FOR UPDATE) either
  // waits for this commit and then deletes the publication, or commits first
  // and this refuses with 404: a publication of a document in Trash cannot
  // stay (ADR-0029, decision 9). The document row itself is not changed.
  public async publish(
    owned: OwnedDocument,
  ): Promise<{ created: boolean; publication: DocumentPublicationDto }> {
    return await this.database.transaction(async (executor) => {
      const document = await this.readOwned(owned, executor, { lock: true });

      this.spend(owned.userId);

      const content = this.currentContent(owned.documentId, document);
      const contentHash = hashOf(content);
      const { created, publication } =
        await this.documentPublicationRepository.upsert(
          {
            content,
            contentHash,
            documentId: owned.documentId,
            title: getDocumentTitle({
              content,
              fallback: DEFAULT_DOCUMENT_TITLE,
            }),
            token: this.token.generate(),
          },
          executor,
        );

      return { created, publication: toDto(publication, true) };
    });
  }

  // Unpublishes; also when there is no publication.
  public async unpublish(owned: OwnedDocument): Promise<void> {
    await this.database.transaction(async (executor) => {
      await this.readOwned(owned, executor);

      this.spend(owned.userId);

      await this.documentPublicationRepository.delete(
        owned.documentId,
        executor,
      );
    });
  }

  // The caller's own published pages (ADR-0029, decision 16).
  public async listOwned(
    userId: string,
  ): Promise<AccountPublicationsResponseDto> {
    const rows = await this.database.transaction(
      async (executor) =>
        await this.documentPublicationRepository.findOwned(userId, executor),
    );

    return {
      items: rows.map((row) => ({
        documentId: row.documentId,
        title: row.title,
        token: row.token,
        publishedAt: row.publishedAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  // The content of the document now: an open room's accepted and not yet
  // written changes, else the stored content, sanitized.
  private currentContent(
    documentId: string,
    document: PublishableDocument,
  ): DocumentContent {
    const parsed = documentContentValidationSchema.safeParse(
      this.documentService.findLive(documentId)?.content ?? document.content,
    );

    if (!parsed.success) {
      throw new Error("The document's content fails the content schema");
    }

    return sanitizeDocumentContent(parsed.data);
  }

  private async readOwned(
    { documentId, userId }: OwnedDocument,
    executor: DatabaseExecutor,
    options: { lock?: boolean } = {},
  ): Promise<PublishableDocument> {
    const document = await this.documentPublicationRepository.findDocument(
      { documentId, userId },
      executor,
      options,
    );

    if (document === null || document.trashedAt !== null) {
      throw new DocumentNotFoundError();
    }

    if (!document.isOwner) {
      throw new DocumentForbiddenError();
    }

    return document;
  }

  private spend(userId: string): void {
    if (!this.limiter.take(userId)) {
      throw new RateLimitedError(this.limiter.retryAfterSeconds);
    }
  }
}

export { DocumentPublicationService };
