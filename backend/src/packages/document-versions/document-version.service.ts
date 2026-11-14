import {
  DocumentAccess,
  type DocumentVersionCreateRequestDto,
  type DocumentVersionDeleteRequestDto,
  type DocumentContent,
  type DocumentVersionDetailResponseDto,
  DocumentVersionKind,
  DocumentVersionLimit,
  type DocumentVersionListQueryDto,
  type DocumentVersionListResponseDto,
  documentVersionCreateValidationSchema,
  documentVersionDeleteValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionListValidationSchema,
  getDocumentSchemaVersion,
} from "@shared/index";
import { type DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionError } from "./libs/exceptions/exceptions";
import { prepareDocumentSnapshot } from "./libs/helpers/helpers";
import { type LockedDocument } from "./libs/types/types";
import { type ILiveDocumentSource } from "~/packages/documents/documents";

type Accessed = { documentId: string; userId: string };
class DocumentVersionService {
  private readonly repository: DocumentVersionRepository;
  private liveDocuments: Pick<ILiveDocumentSource, "withCurrentSnapshot"> = {
    withCurrentSnapshot: async (_id, callback) => await callback(() => null),
  };
  public constructor(repository: DocumentVersionRepository) {
    this.repository = repository;
  }
  public setLiveDocumentSource(
    source: Pick<ILiveDocumentSource, "withCurrentSnapshot">,
  ): void {
    this.liveDocuments = source;
  }

  // Automatic point of the persisted content (ADR-0017, decision 3). The
  // caller has flushed the room, so the row holds every accepted change it
  // wants covered. Capture, dedupe against the newest point and retention
  // share one transaction under the document row lock; a failure rolls all
  // of it back and is thrown, never reported as a point.
  public async captureAutomatic(
    documentId: string,
    { now = new Date(), reason = "changed" } = {},
  ): Promise<"baseline" | "created" | "missing" | "unchanged"> {
    if (
      reason === "opened" &&
      !(await this.repository.hasUnrecordedChanges(documentId))
    )
      return "unchanged";
    const outcome = await this.repository.withLockedDocument(
      documentId,
      async (document, repository) => {
        const snapshot = prepareDocumentSnapshot(document.content);
        let result: "baseline" | "created" | "unchanged" = "unchanged";
        if (document.lastHistorySequence === 0) {
          await this.ensureBaseline({
            document: { ...document },
            repository,
            content: snapshot.content,
          });
          result = "baseline";
        } else {
          const latest = await repository.latest(document.id);
          if (latest?.contentHash !== snapshot.contentHash) {
            await repository.create({
              ...snapshot,
              documentId: document.id,
              sourceGeneration: document.generation,
              historySequence: await repository.nextSequence(document.id),
              kind: DocumentVersionKind.AUTOMATIC,
            });
            result = "created";
          }
        }
        await repository.pruneAutomatic({
          documentId: document.id,
          limits: {
            count: DocumentVersionLimit.AUTOMATIC_COUNT,
            maxAgeMs: DocumentVersionLimit.AUTOMATIC_MAX_AGE_MS,
            maxBytes: DocumentVersionLimit.AUTOMATIC_BYTES,
          },
          now,
        });
        return result;
      },
    );
    return outcome ?? "missing";
  }

  public async list(
    accessed: Accessed & DocumentVersionListQueryDto,
  ): Promise<DocumentVersionListResponseDto> {
    // Never wait for room opening/closing while holding a database lock:
    // close flush may itself be waiting to update that document.
    return await this.withSnapshot(
      accessed,
      async (live, document, repository) => {
        await this.ensureBaseline({
          document,
          repository,
          content: live ?? document.content,
        });
        const rows = await repository.list({
          ...accessed,
          historyFloor: document.historyFloor,
          before: accessed.before,
          pageSize: accessed.pageSize,
        });
        const items = rows
          .slice(0, accessed.pageSize)
          .map(({ createdAt, ...item }) => ({
            ...item,
            createdAt: createdAt.toISOString(),
          }));
        return documentVersionListValidationSchema.parse({
          items,
          nextCursor:
            rows.length > accessed.pageSize
              ? String(items.at(-1)?.historySequence)
              : null,
          restoreEnabled: false,
        });
      },
    );
  }

  public async find(
    accessed: Accessed & { versionId: string },
  ): Promise<DocumentVersionDetailResponseDto> {
    return await this.repository.withDocument(
      accessed,
      async (document, repository) => {
        const entity = await repository.find({
          ...accessed,
          historyFloor: document.historyFloor,
        });
        if (entity === null) throw new DocumentVersionError("not-found");
        const { content, schemaVersion, contentHash, contentBytes } =
          entity.toObject();
        const version = entity.toMetadata();
        if (schemaVersion !== getDocumentSchemaVersion())
          return documentVersionDetailValidationSchema.parse({
            version,
            compatible: false,
            reason: "unsupported-schema",
          });
        const snapshot = prepareDocumentSnapshot(content);
        if (
          snapshot.contentHash !== contentHash ||
          snapshot.contentBytes !== contentBytes
        )
          throw new DocumentVersionError("invalid-snapshot");
        return documentVersionDetailValidationSchema.parse({
          version,
          compatible: true,
          content: snapshot.content,
        });
      },
    );
  }

  public async create(
    accessed: Accessed & { payload: DocumentVersionCreateRequestDto },
  ) {
    const parsed = documentVersionCreateValidationSchema.safeParse(
      accessed.payload,
    );
    if (!parsed.success) throw new DocumentVersionError("invalid-snapshot");
    return await this.withSnapshot(
      accessed,
      async (live, document, repository) => {
        this.checkWritable(document);
        if (document.access === DocumentAccess.VIEWER)
          throw new DocumentVersionError("forbidden");
        const snapshot = prepareDocumentSnapshot(live ?? document.content);
        const usage = await repository.protectedUsage(document.id);
        const namedCount =
          usage.find(({ kind }) => kind === DocumentVersionKind.NAMED)?.count ??
          0;
        const bytes = usage.reduce(
          (total, group) => total + Number(group.bytes ?? 0),
          0,
        );
        if (
          namedCount >= DocumentVersionLimit.NAMED_COUNT ||
          bytes + snapshot.contentBytes > DocumentVersionLimit.PROTECTED_BYTES
        ) {
          throw new DocumentVersionError("limit");
        }
        await this.ensureBaseline({
          document,
          repository,
          content: live ?? document.content,
        });
        const entity = await repository.create({
          ...snapshot,
          documentId: document.id,
          sourceGeneration: document.generation,
          historySequence: await repository.nextSequence(document.id),
          kind: DocumentVersionKind.NAMED,
          name: parsed.data.name,
          checkpointCreatorId: accessed.userId,
        });
        return documentVersionDetailValidationSchema.parse({
          version: entity.toMetadata(),
          compatible: true,
          content: snapshot.content,
        });
      },
    );
  }

  public async delete(
    accessed: Accessed & {
      versionId: string;
      payload: DocumentVersionDeleteRequestDto;
    },
  ): Promise<void> {
    if (
      !documentVersionDeleteValidationSchema.safeParse(accessed.payload).success
    )
      throw new DocumentVersionError("invalid-snapshot");
    await this.repository.withDocument(
      accessed,
      async (document, repository) => {
        this.checkWritable(document);
        if (document.access !== DocumentAccess.OWNER)
          throw new DocumentVersionError("forbidden");
        const version = await repository.find({ ...accessed, historyFloor: 0 });
        if (version === null) throw new DocumentVersionError("not-found");
        if (
          version.toObject().kind !== DocumentVersionKind.NAMED &&
          version.toObject().kind !== DocumentVersionKind.BEFORE_RESTORE
        ) {
          throw new DocumentVersionError("forbidden");
        }
        await repository.deleteProtected(accessed);
      },
    );
  }

  private checkWritable(document: LockedDocument): void {
    if (document.archivedAt !== null)
      throw new DocumentVersionError("inactive");
  }

  private async withSnapshot<T>(
    accessed: Accessed,
    callback: (
      content: DocumentContent | null,
      document: LockedDocument,
      repository: DocumentVersionRepository,
    ) => Promise<T>,
  ): Promise<T> {
    // Authorize before touching the room; recheck under locks after waiting.
    // A revoke/rejoin must not relabel a pre-membership snapshot as new history.
    const before = await this.repository.withDocument(
      accessed,
      async (document) => ({
        generation: document.generation,
        historyFloor: document.historyFloor,
        membershipCreatedAt: document.membershipCreatedAt,
      }),
    );
    return await this.liveDocuments.withCurrentSnapshot(
      accessed.documentId,
      async (readContent) =>
        await this.repository.withDocument(
          accessed,
          async (document, repository) => {
            if (
              before.generation !== document.generation ||
              before.historyFloor !== document.historyFloor ||
              before.membershipCreatedAt !== document.membershipCreatedAt
            )
              throw new DocumentVersionError("not-found");
            return await callback(readContent(), document, repository);
          },
        ),
    );
  }

  private async ensureBaseline({
    document,
    repository,
    content,
  }: {
    document: Pick<LockedDocument, "generation" | "id" | "lastHistorySequence">;
    repository: DocumentVersionRepository;
    content: unknown;
  }): Promise<void> {
    if (document.lastHistorySequence !== 0) return;
    const snapshot = prepareDocumentSnapshot(content);
    await repository.create({
      ...snapshot,
      documentId: document.id,
      historySequence: await repository.nextSequence(document.id),
      sourceGeneration: document.generation,
      kind: DocumentVersionKind.BASELINE,
    });
  }
}
export { DocumentVersionService };
