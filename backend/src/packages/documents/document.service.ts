import {
  DEFAULT_DOCUMENT_TITLE,
  DocumentAccess,
  type DocumentAccessValue,
  type DocumentCreateRequestDto,
  type DocumentListQueryDto,
  type DocumentListResponseDto,
  DocumentListScope,
  type DocumentResponseDto,
  type DocumentSharedListResponseDto,
  type DocumentSharedSummaryDto,
  type DocumentSummaryDto,
  getDocumentExcerpt,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentEntity } from "./document.entity";
import { type DocumentRepository } from "./document.repository";
import {
  DocumentNotFoundError,
  DocumentStateInvalidError,
} from "./libs/exceptions/exceptions";
import { readDocumentState } from "./libs/helpers/read-document-state/read-document-state.helper";
import { type ILiveDocumentSource } from "./libs/interfaces/interfaces";
import {
  type DocumentSharedSummaryObject,
  type DocumentSummaryObject,
  type LiveDocumentObject,
} from "./libs/types/types";
import {
  type Database,
  type DatabaseExecutor,
} from "~/libs/packages/database/database";

type Constructor = {
  database: Pick<Database, "transaction">;
  documentRepository: Pick<
    DocumentRepository,
    | "countOwned"
    | "countShared"
    | "create"
    | "createForDraft"
    | "findAccessible"
    | "findOwnedPage"
    | "findSharedPage"
  >;
};

// A document as one user asks for it: by id, as its owner or a member.
type AccessedDocument = {
  id: string;
  userId: string;
};

// `live` is the document's open collaboration room, when it holds changes
// the row has not got yet: its content, title and last change win.
const toDocumentResponse = (
  document: DocumentEntity,
  access: DocumentAccessValue,
  live: LiveDocumentObject | null = null,
): DocumentResponseDto => {
  const { content, createdAt, id, title, updatedAt, version } = {
    ...document.toObject(),
    ...live,
  };

  return {
    id,
    title,
    content,
    version,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    access,
  };
};

// Until the collaboration barrel connects its room registry, no document is
// open in a room.
const NO_LIVE_DOCUMENTS: ILiveDocumentSource = {
  findLive: () => null,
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

// A row of the shared list: the summary, its owner and the caller's role.
const toDocumentSharedSummary = ({
  access,
  ownerEmail,
  ...summary
}: DocumentSharedSummaryObject): DocumentSharedSummaryDto => {
  return {
    ...toDocumentSummary(summary),
    owner: { email: ownerEmail },
    access,
  };
};

// What is stored for a new document's state (ADR-0010, decision 6), as a
// room's write stores it: the Y.Doc checked and repaired
// (readDocumentState), the content derived from it and rebuilt by
// sanitizeDocumentContent, which drops links whose href getLinkHref
// refuses, the title from its first heading (else "Untitled") and the
// excerpt a list shows from the text after it.
const toStored = ({ state }: DocumentCreateRequestDto) => {
  const read = readDocumentState(state);

  if (read === null) {
    throw new DocumentStateInvalidError();
  }

  const content = sanitizeDocumentContent(read.content);

  return {
    collaborationState: read.state,
    content,
    excerpt: getDocumentExcerpt(content),
    title: getDocumentTitle({ content, fallback: DEFAULT_DOCUMENT_TITLE }),
  };
};

// Documents and who may use them (ADR-0007, ADR-0008, ADR-0010). Knows
// nothing about HTTP: a document the caller neither owns nor is a member
// of rejects with DocumentNotFoundError, a new document's state that is
// not a valid document with DocumentStateInvalidError. Changes to a
// document go through its collaboration room, not through this service.
class DocumentService {
  private readonly database: Constructor["database"];

  private readonly documentRepository: Constructor["documentRepository"];

  private liveDocuments: ILiveDocumentSource = NO_LIVE_DOCUMENTS;

  public constructor({ database, documentRepository }: Constructor) {
    this.database = database;
    this.documentRepository = documentRepository;
  }

  // Called once, by the collaboration barrel with its room registry
  // (ADR-0010, decision 7): from then on `find` answers with an open room's
  // content. A setter rather than a constructor argument because the
  // registry is built from this package's repository, so documents never
  // import collaboration.
  public setLiveDocumentSource(source: ILiveDocumentSource): void {
    this.liveDocuments = source;
  }

  public async create({
    ownerId,
    payload,
  }: {
    ownerId: string;
    payload: DocumentCreateRequestDto;
  }): Promise<{ document: DocumentResponseDto; isCreated: boolean }> {
    // Checked first, a repeat too: a request the schema and the state check
    // refuse is refused whether or not its draft has a document.
    const { collaborationState, ...stored } = toStored(payload);
    const document = DocumentEntity.initializeNew({ ...stored, ownerId });

    if (payload.draftId === undefined) {
      return {
        document: toDocumentResponse(
          await this.documentRepository.create(document, collaborationState),
          DocumentAccess.OWNER,
        ),
        isCreated: true,
      };
    }

    // A repeat gets the document as stored; its own state is not written.
    // The draft's changes since the first request reach the room when the
    // draft connects (sync step 2 of the same Y.Doc).
    const created = await this.documentRepository.createForDraft({
      collaborationState,
      document,
      draftId: payload.draftId,
    });

    return {
      document: toDocumentResponse(created.document, DocumentAccess.OWNER),
      isCreated: created.isCreated,
    };
  }

  // `owned` (the default) lists the user's own documents, `shared` those the
  // user is a member of, with each owner and the user's role.
  public async findAll({
    page,
    pageSize,
    scope = DocumentListScope.OWNED,
    userId,
  }: DocumentListQueryDto & {
    userId: string;
  }): Promise<DocumentListResponseDto | DocumentSharedListResponseDto> {
    const window = { limit: pageSize, offset: (page - 1) * pageSize };

    if (scope === DocumentListScope.SHARED) {
      const [documents, total] = await this.readPage(async (executor) => {
        return [
          await this.documentRepository.findSharedPage(
            { ...window, userId },
            executor,
          ),
          await this.documentRepository.countShared(userId, executor),
        ] as const;
      });

      return {
        items: documents.map((document) => toDocumentSharedSummary(document)),
        total,
        page,
        pageSize,
      };
    }

    const [documents, total] = await this.readPage(async (executor) => {
      return [
        await this.documentRepository.findOwnedPage(
          { ...window, ownerId: userId },
          executor,
        ),
        await this.documentRepository.countOwned(userId, executor),
      ] as const;
    });

    return {
      items: documents.map((document) => toDocumentSummary(document)),
      total,
      page,
      pageSize,
    };
  }

  public async find(accessed: AccessedDocument): Promise<DocumentResponseDto> {
    const found = await this.documentRepository.findAccessible(accessed);

    if (found === null) {
      throw new DocumentNotFoundError();
    }

    // Read after the access check: the room is per document, not per
    // caller.
    return toDocumentResponse(
      found.document,
      found.access,
      this.liveDocuments.findLive(accessed.id),
    );
  }

  // One read-only REPEATABLE READ transaction: the page and the total come
  // from one snapshot, so a room's write or a create between the two queries cannot
  // make them disagree. A single query with count(*) over () would lose
  // the total on a page past the end, where no row comes back.
  private async readPage<T>(
    callback: (executor: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    return await this.database.transaction(callback, {
      accessMode: "read only",
      isolationLevel: "repeatable read",
    });
  }
}

export { DocumentService };
