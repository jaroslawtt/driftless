import {
  DEFAULT_DOCUMENT_TITLE,
  DocumentAccess,
  type DocumentAccessValue,
  type DocumentBulkRequestDto,
  type DocumentCreateRequestDto,
  type DocumentListQueryDto,
  type DocumentListResponseDto,
  DocumentListScope,
  type DocumentResponseDto,
  type DocumentSharedListResponseDto,
  type DocumentSharedSummaryDto,
  type DocumentSummaryDto,
  getDefaultDocumentListSort,
  getDocumentExcerpt,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "@shared/index";
import { DocumentEntity } from "./document.entity";
import { type DocumentRepository } from "./document.repository";
import {
  DocumentForbiddenError,
  DocumentInTrashError,
  DocumentNotFoundError,
  DocumentNotInTrashError,
  DocumentStateInvalidError,
} from "./libs/exceptions/exceptions";
import { readDocumentState } from "./libs/helpers/read-document-state/read-document-state.helper";
import {
  type IDocumentLifecycleListener,
  type ILiveDocumentSource,
} from "./libs/interfaces/interfaces";
import {
  type DocumentLifecycleAction,
  type DocumentSharedSummaryObject,
  type DocumentSummaryObject,
  type LiveDocumentObject,
} from "./libs/types/types";
import { toSafeLogEntry } from "~/libs/helpers/helpers";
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
    | "deleteTrashed"
    | "findAccessible"
    | "findLifecycleForUpdate"
    | "findOwnedPage"
    | "findSharedPage"
    | "updateLifecycle"
  >;
};

// Archive, unarchive, trash, restore or purge of documents by one user.
type LifecycleChange = DocumentBulkRequestDto & { userId: string };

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
  const {
    archivedAt,
    content,
    createdAt,
    id,
    title,
    trashedAt,
    updatedAt,
    version,
  } = {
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
    archivedAt: archivedAt?.toISOString() ?? null,
    trashedAt: trashedAt?.toISOString() ?? null,
    access,
  };
};

// Until the collaboration barrel connects its room registry, no document is
// open in a room.
const NO_LIVE_DOCUMENTS: ILiveDocumentSource = {
  findLive: () => null,
};

// Until the collaboration barrel connects its room registry, no room is
// told about documents moved to Trash.
const NO_LIFECYCLE_LISTENER: IDocumentLifecycleListener = {
  onDocumentsTrashed: async () => {},
};

// A list row as the API sends it: ISO dates, the stored excerpt.
const toDocumentSummary = ({
  archivedAt,
  createdAt,
  trashedAt,
  updatedAt,
  ...summary
}: DocumentSummaryObject): DocumentSummaryDto => {
  return {
    ...summary,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    archivedAt: archivedAt?.toISOString() ?? null,
    trashedAt: trashedAt?.toISOString() ?? null,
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

// Documents and who may use them (ADR-0007, ADR-0008, ADR-0010, ADR-0011).
// Knows nothing about HTTP: a document the caller neither owns nor is a
// member of rejects with DocumentNotFoundError, a new document's state that
// is not a valid document with DocumentStateInvalidError, a member's
// archive, trash or purge with DocumentForbiddenError, an archive of a
// document in Trash with DocumentInTrashError, a purge of one out of Trash
// with DocumentNotInTrashError. Changes to a document's text go through
// its collaboration room, not through this service.
class DocumentService {
  private readonly database: Constructor["database"];

  private readonly documentRepository: Constructor["documentRepository"];

  private lifecycleListener: IDocumentLifecycleListener = NO_LIFECYCLE_LISTENER;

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

  // Called once, by the collaboration barrel with its room registry
  // (ADR-0011, decision 6): from then on `trash` closes the rooms of the
  // documents it moved. A setter for the reason above.
  public setLifecycleListener(listener: IDocumentLifecycleListener): void {
    this.lifecycleListener = listener;
  }

  // The owner's documents leave the active lists, theirs and the members'
  // (ADR-0011, decision 2); they still open and change.
  public async archive(change: LifecycleChange): Promise<void> {
    await this.changeLifecycle("archive", change);
  }

  public async unarchive(change: LifecycleChange): Promise<void> {
    await this.changeLifecycle("unarchive", change);
  }

  // Into Trash: the owner still reads them, nobody edits them, a member
  // has no access. Once committed, their open rooms are closed and written
  // before this resolves (ADR-0011, decision 6), so the stored content is
  // final when the caller answers. The listener gets every requested id,
  // not only those this request moved: a repeat that raced another trash
  // of the same document, or met a room closing on its own, still waits
  // for that room's write.
  public async trash(change: LifecycleChange): Promise<void> {
    await this.changeLifecycle("trash", change);

    try {
      await this.lifecycleListener.onDocumentsTrashed(change.ids);
    } catch (error: unknown) {
      // The trash is committed: the documents are in Trash whatever a room
      // did on closing, so the caller is not told it failed.
      console.error(
        "Closing the rooms of documents moved to Trash failed",
        toSafeLogEntry(error),
      );
    }
  }

  public async restore(change: LifecycleChange): Promise<void> {
    await this.changeLifecycle("restore", change);
  }

  // Delete forever (ADR-0011, decision 5): only documents in Trash, all or
  // nothing in the order of the other lifecycle changes, then 409 for any
  // document not in Trash. Their share link and members go by cascade. A
  // document in Trash has no open room (it closed on trash and none
  // opens), so no listener is told; were one left open, its next write
  // finds no row and closes everyone with 4404 (ADR-0010).
  public async purge({ ids, userId }: LifecycleChange): Promise<void> {
    await this.database.transaction(async (executor) => {
      const found = await this.lockOwned({ ids, userId }, executor);

      if (found.some(({ trashedAt }) => trashedAt === null)) {
        throw new DocumentNotInTrashError();
      }

      await this.documentRepository.deleteTrashed(
        { ids, ownerId: userId },
        executor,
      );
    });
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

  // `owned` (the default) lists the user's own active documents, `shared`
  // the active ones the user is a member of, with each owner and the
  // user's role, `archived` and `trashed` the user's own archived documents
  // and those in Trash (ADR-0011, decision 4). The filters narrow the page
  // and `total` alike; `unfilteredTotal` counts the list without them, by a
  // second count in the same snapshot only when a filter is on: `sort`
  // changes no number (ADR-0012, decision 4).
  public async findAll({
    page,
    pageSize,
    scope = DocumentListScope.OWNED,
    sort,
    userId,
    ...filters
  }: DocumentListQueryDto & {
    userId: string;
  }): Promise<DocumentListResponseDto | DocumentSharedListResponseDto> {
    const window = {
      limit: pageSize,
      offset: (page - 1) * pageSize,
      sort: sort ?? getDefaultDocumentListSort(scope),
    };
    const isFiltered = Object.values(filters).some(
      (value) => value !== undefined,
    );

    if (scope === DocumentListScope.SHARED) {
      const [documents, total, unfilteredTotal] = await this.readPage(
        async (executor) => {
          const filtered = await this.documentRepository.countShared(
            { filters, userId },
            executor,
          );

          return [
            await this.documentRepository.findSharedPage(
              { ...window, filters, userId },
              executor,
            ),
            filtered,
            isFiltered
              ? await this.documentRepository.countShared(
                  { filters: {}, userId },
                  executor,
                )
              : filtered,
          ] as const;
        },
      );

      return {
        items: documents.map((document) => toDocumentSharedSummary(document)),
        total,
        unfilteredTotal,
        page,
        pageSize,
      };
    }

    const [documents, total, unfilteredTotal] = await this.readPage(
      async (executor) => {
        const filtered = await this.documentRepository.countOwned(
          { filters, ownerId: userId, scope },
          executor,
        );

        return [
          await this.documentRepository.findOwnedPage(
            { ...window, filters, ownerId: userId, scope },
            executor,
          ),
          filtered,
          isFiltered
            ? await this.documentRepository.countOwned(
                { filters: {}, ownerId: userId, scope },
                executor,
              )
            : filtered,
        ] as const;
      },
    );

    return {
      items: documents.map((document) => toDocumentSummary(document)),
      total,
      unfilteredTotal,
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

  // All or nothing (ADR-0011, decision 5), in one transaction: the
  // documents are read and locked with the caller's access, then changed
  // by one UPDATE. Any id the caller may not read rejects the whole request
  // with DocumentNotFoundError, then any document the caller does not own
  // with DocumentForbiddenError, then, for archive and unarchive, any
  // document in Trash with DocumentInTrashError; nothing is written then.
  // A repeat changes no row.
  private async changeLifecycle(
    action: DocumentLifecycleAction,
    { ids, userId }: LifecycleChange,
  ): Promise<void> {
    await this.database.transaction(async (executor) => {
      const found = await this.lockOwned({ ids, userId }, executor);
      const isTrashRefused = action === "archive" || action === "unarchive";

      if (isTrashRefused && found.some(({ trashedAt }) => trashedAt !== null)) {
        throw new DocumentInTrashError();
      }

      await this.documentRepository.updateLifecycle(
        { action, ids, ownerId: userId },
        executor,
      );
    });
  }

  // The documents with these ids, locked FOR UPDATE until the transaction
  // ends, once every one is the caller's: any id the caller may not read
  // rejects with DocumentNotFoundError, then any document the caller does
  // not own with DocumentForbiddenError.
  private async lockOwned(
    { ids, userId }: LifecycleChange,
    executor: DatabaseExecutor,
  ): Promise<
    Awaited<ReturnType<DocumentRepository["findLifecycleForUpdate"]>>
  > {
    const found = await this.documentRepository.findLifecycleForUpdate(
      { ids, userId },
      executor,
    );

    if (found.length < ids.length) {
      throw new DocumentNotFoundError();
    }

    if (found.some(({ access }) => access !== DocumentAccess.OWNER)) {
      throw new DocumentForbiddenError();
    }

    return found;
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
